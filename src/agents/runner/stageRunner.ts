/** Диспетчер этапов пайплайна: runStage и нормализация результата. */

import { ExtractedEntityDiff, isBuiltInAgentId } from '../../types/agent';
import { Book, DEFAULT_GENERATION_CHANNEL, GenerationChannel } from '../../types/book';
import { PipelineStage } from '../../types/pipeline';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { isQuotaError } from '../../utils/llmClient';
import { hasActiveApiKey, stageChannelForRun, stageMode } from '../../utils/pipelineResolve';
import { buildExternalPrompt } from '../../utils/externalPrompt';
import { DEFAULT_EXTERNAL_CHAT_ID, getExternalChat } from '../../data/externalChats';
import {
  CallTarget,
  hasRouteCredentials,
  isModelRouteUnavailable,
  resolveCallRoute,
  resolveStageModelRoute,
} from '../../utils/stageModelRouting';
import type { StageRunMeta } from '../../types/analysis';
import { buildStageRunMeta } from '../../utils/analyticsProvenance';

import { enforceSourceQuotes, readWorldPassport, repairRejectedQuotes, runBetaReader, runContinuityChecker, runCritic, runEditor, runEntityExtractorDetailed, runWriter } from './builtinAgents';
import type { ChapterMeta } from './chapterMetaAgent';
import type { RejectedDiffRecord } from '../../types/revision';
import { findEffectiveAgentConfig } from './config';
import { fallbackAgentConfig, runCustomAgent } from './customAgents';
import { callJsonAgent } from './call';
import { buildExternalStagePrompt } from './externalStage';
import { buildStageUserPrompt } from './stagePrompts';
import { isSchemaId } from '../schemaRegistry';
import { isJsonRepaired } from '../jsonStage';
import { splitPlanTitle } from './promptBuilders';
import { splitProseAndContinuation } from '../../utils/proseCleaner';
import { parseScenePlanLines } from '../../utils/scenePlan';
import type { ScenePlan } from '../../types/scenePlan';
import { sanitizeText } from '../../utils/textHygiene';
import { revisionTextFrom } from '../../utils/jsonExtract';
import { customSchemaNoTextMessage } from '../../data/errorMessages';
import type { TokenHandler } from './context';

/**
 * Результат одного этапа пайплайна, приведённый к типу этапа (`kind`).
 * Раньше тип назывался `StageRunResult`; переименован в `StageOutput`, чтобы
 * освободить имя под обёртку `StageRunResult<T>` (см. ниже).
 */
export type StageOutput =
  | { kind: 'plan'; title?: string; plan: string; scenePlan?: ScenePlan }
  | {
      kind: 'prose';
      prose: string;
      /** Название главы из мета-блока (`[НАЗВАНИЕ]`). */
      title?: string;
      summary?: string;
      continuationSuggestions?: string[];
      truncationSuspected?: boolean;
    }
  // «Мир» несёт и отброшенные записи: без них диалог не покажет автору, что
  // именно не подтвердилось цитатой, и факт молча потеряется. `meta` — паспорт
  // главы из того же ответа: один писатель (`applyWorldPassport`), а не второй
  // запрос после ревизии.
  | {
      kind: 'world';
      diff: ExtractedEntityDiff;
      rejected: RejectedDiffRecord[];
      meta?: ChapterMeta | null;
      /** Ответ пришёл оборванным и был восстановлен; канон стоит проверить. */
      repaired?: boolean;
    }
  // `skipped` — этап не выполнялся (выключены обе проверки непрерывности):
  // текст нейтральный, но «Готово» и замечание из него не делаются.
  | { kind: 'analysis'; text: string; skipped?: boolean }
  | { kind: 'revision'; prose: string };

/**
 * Обёртка прогона этапа. `done` — обычный результат (API или свой агент),
 * `needsExternal` — этап должен быть выполнен вручную во внешнем чате: несёт
 * уже собранный промпт и метаданные для диалога.
 *
 * `meta` обязательна: провенанс прогона (провайдер, модель, лимиты, версия
 * промпта) собирается **здесь**, из уже разрешённого маршрута, а не в каждом
 * хуке. Забытая мета — ошибка компиляции, а не тихая потеря данных.
 */
/**
 * Почему этап ушёл в ручной чат: `manual` — так задано каналом, `no-key` —
 * выбран API, но ключа нет, `model` — недоступна модель этапа, `quota` —
 * провайдер ответил ошибкой лимита. Причина нужна UI: молчаливый переход в чат
 * выглядит как сбой, а не как решение.
 */
type StageNeedsExternalReason = 'manual' | 'no-key' | 'model' | 'quota';

export type StageRunResult<T> =
  | { status: 'done'; result: T; meta: StageRunMeta }
  | {
      status: 'needsExternal';
      prompt: string;
      agentName: string;
      agentId: string;
      responseFormat: 'text' | 'json';
      reason: StageNeedsExternalReason;
    };

/**
 * Приведение ответа своего агента к виду этапа. «Мир» сюда не попадает: у него
 * своя ветка со схемой (`ExtractedEntityDiffSchema`), а не разбор строки.
 * Тип параметра это фиксирует — попытка позвать функцию для «Мира» станет
 * ошибкой компиляции, а не мёртвой веткой с `JSON.parse` без `try/catch`.
 */
function coerceCustomResult(
  stageKind: Exclude<PipelineStage['kind'], 'world'>,
  output: string
): StageOutput {
  switch (stageKind) {
    case 'plan': {
      // Свой агент плана тоже может отдать строку «НАЗВАНИЕ: …» — разбираем её
      // тем же сплиттером, что и встроенный архитектор.
      const { title, plan } = splitPlanTitle(output);
      const scenePlan = parseScenePlanLines(plan);
      return { kind: 'plan', title: title || undefined, plan, ...(scenePlan ? { scenePlan } : {}) };
    }
    case 'revision':
      return { kind: 'revision', prose: sanitizeText(output, 'generate').text };
    case 'prose': {
      // Свой агент прозы может отдать мета-блок с названием. Разбираем его тем
      // же сплиттером, что и Writer; без метки поведение не меняется.
      const parsed = splitProseAndContinuation(output);
      return parsed.title
        ? {
            kind: 'prose',
            prose: parsed.prose,
            title: parsed.title,
            summary: parsed.summary,
            continuationSuggestions: parsed.continuationSuggestions,
          }
        : { kind: 'prose', prose: sanitizeText(output, 'generate').text };
    }
    case 'analysis':
    default:
      return { kind: 'analysis', text: output };
  }
}

/**
 * Обобщённый прогон одного этапа пайплайна через API. Встроенные агенты уходят
 * в свои специализированные функции, свои — через runCustomAgent, а результат
 * приводится к виду, соответствующему типу этапа (kind).
 */
export interface StageRunOptions {
  /** Сводка «паспорта правок» для ревизии (накопленная по analysis-этапам). */
  critiqueSummary?: string;
  /** Указание на прогон: сессионное влияние автора, в книгу не пишется. */
  runDirective?: string;
  /** Непрерывный API-прогон: один авторемонт цитат «Мира». */
  autoRepairQuotes?: boolean;
  /** Непрерывный прогон: «не повторять» из P0/P1 прошлой главы без вопроса. */
  autoLearnStyle?: boolean;
}

async function runStageApi(
  book: Book,
  chapterNumber: number,
  stage: PipelineStage,
  onToken?: TokenHandler,
  opts: StageRunOptions = {},
  /** Наблюдатель фактической цели: резерв после сбоя должен попасть в мету. */
  onActualTarget?: (target: CallTarget) => void
): Promise<StageOutput> {
  // Терпимое чтение: у своего агента, удалённого из набора, есть законный
  // фолбэк (`fallbackAgentConfig`) — пайплайн не должен падать.
  const agent = findEffectiveAgentConfig(stage.agentId, book);
  const chapter = book.chapters.find(ch => ch.number === chapterNumber);
  // Модель этапа важнее маршрута «по агенту»: внутри прогона этап сам решает,
  // каким провайдером и какой моделью он выполняется.
  const route = {
    ...resolveCallRoute(resolveStageModelRoute(stage)),
    ...(onActualTarget ? { onActualTarget } : {}),
  };
  const builtIn = !!agent && agent.builtIn === true && isBuiltInAgentId(stage.agentId);

  if (!builtIn) {
    const config = agent || fallbackAgentConfig(stage.agentId);
    const userPrompt = buildStageUserPrompt(book, stage, chapterNumber, {
      runDirective: opts.runDirective,
      critiqueSummary: opts.critiqueSummary,
    });

    // Свой агент на «Мире» обязан вернуть дифф: схема + один повтор вместо
    // «сырого» `JSON.parse`, который падал на любой лишней реплике модели.
    if (stage.kind === 'world') {
      let repaired = false;
      const diff = await callJsonAgent({
        book,
        agent: config,
        userPrompt,
        schemaId: 'extractedEntityDiff',
        agentName: config.name,
        errorLabel: 'Ошибка своего агента мира',
        // Модель этапа действует и для своего «Мира»: иначе свой агент тихо
        // уходил на модель «по агенту», а провенанс показывал модель этапа.
        route,
        onRaw: raw => {
          repaired = isJsonRepaired(raw);
        },
      });
      let enforced = enforceSourceQuotes(diff, chapter?.content || '');
      if (opts.autoRepairQuotes && enforced.rejected.length > 0) {
        enforced = await repairRejectedQuotes(
          book,
          chapter?.content || '',
          diff,
          enforced.rejected,
          route
        );
      }
      return {
        kind: 'world',
        diff: enforced.diff,
        rejected: enforced.rejected,
        meta: readWorldPassport(diff),
        repaired,
      };
    }

    // Свой JSON-агент с выбранной схемой на анализе/ревизии валидируется так же,
    // как встроенный: иначе «структурный» ответ проверялся только на «Мире», а
    // на анализе принимался любой JSON.
    const schemaId = config.responseFormat === 'json' ? config.schemaId : undefined;
    if (schemaId && isSchemaId(schemaId) && (stage.kind === 'analysis' || stage.kind === 'revision')) {
      const validated = await callJsonAgent({
        book,
        agent: config,
        userPrompt,
        schemaId,
        agentName: config.name,
        errorLabel: `Ошибка своего агента «${config.name}»`,
        route,
      });
      // Форма этапа остаётся прежней, а вот содержимое — разное. Анализ: текст
      // есть текст, поэтому JSON как есть (его читают замечания и паспорт правок).
      if (stage.kind === 'analysis') {
        return coerceCustomResult('analysis', JSON.stringify(validated));
      }
      // Ревизия: в главу едет **текст правки**, а не JSON ответа. Поля, из
      // которых он берётся, перечислены в `revisionTextFrom` (эвристика, порядок
      // документирован там же и в подсказке агента). Нет текста — прогон встаёт
      // с объяснением: молча записать объект схемой нельзя.
      const revisionText = revisionTextFrom(validated);
      if (!revisionText) throw new Error(customSchemaNoTextMessage(config.name));
      return { kind: 'revision', prose: revisionText };
    }

    // Маршрут этапа передаётся явно: вызов и провенанс обязаны видеть одну
    // модель. `reuseContext: false` — этап не диалог: история прошлых
    // user-промптов (в них весь контекст и текст главы) только раздувала вход.
    const output = await runCustomAgent(book, config, { userPrompt, onToken, route });
    return coerceCustomResult(stage.kind, output);
  }

  switch (stage.agentId) {
    case 'writer': {
      const r = await runWriter(
        book,
        chapterNumber,
        chapter?.plan || '',
        onToken,
        route,
        opts.runDirective,
        opts.autoLearnStyle === true
      );
      return {
        kind: 'prose',
        prose: r.prose,
        title: r.title,
        summary: r.summary,
        continuationSuggestions: r.continuationSuggestions,
        truncationSuspected: r.truncationSuspected,
      };
    }
    case 'editor': {
      // Номер главы обязателен: без него редактор в API не видел ни меток
      // автора, ни фокала, ни ветки — чат видел, API нет.
      const prose = await runEditor(book, chapter?.content || '', chapterNumber, onToken, route);
      // Контракт редактора допускает и анализ, и ревизию. Раньше ответ всегда
      // помечался `revision`, и анализ-этап падал на сверке формы, хотя
      // валидатор его пропускал. Форму задаёт сам этап, содержимое — текст.
      return stage.kind === 'analysis'
        ? { kind: 'analysis', text: prose }
        : { kind: 'revision', prose };
    }
    case 'entityExtractor': {
      const { diff, rejected, meta, repaired } = await runEntityExtractorDetailed(
        book,
        chapter?.content || '',
        chapterNumber,
        route,
        { autoRepairQuotes: opts.autoRepairQuotes }
      );
      return { kind: 'world', diff, rejected, meta, repaired };
    }
    case 'continuityChecker': {
      // Флаг «этап не выполнялся» едет с результатом: его читают таймлайн и
      // книга, иначе выключенные проверки выглядели бы как успешная проверка.
      const continuity = await runContinuityChecker(
        book,
        chapter?.content || '',
        chapterNumber,
        route
      );
      return {
        kind: 'analysis',
        text: JSON.stringify(continuity),
        ...(continuity.skipped ? { skipped: true } : {}),
      };
    }
    case 'betaReader':
      return {
        kind: 'analysis',
        text: await runBetaReader(book, chapter?.content || '', onToken, route),
      };
    case 'critic':
      return {
        kind: 'analysis',
        text: JSON.stringify(await runCritic(book, chapter?.content || '', chapterNumber, route)),
      };
    // `reviser` здесь недостижим: ревизия в прогоне идёт своим путём
    // (`hooks/continuousRevisionStage`, ручной запуск — `useRevisionRun`), а
    // мёртвая ветка держала скрытый второй вызов Критика — расход ключа за
    // спиной автора. `outliner` — так же: план собирает `runChapterPlanner`.
    default:
      throw new Error(
        `Неизвестный встроенный агент этапа: «${stage.agentId}». Проверьте пайплайн.`
      );
  }
}

/**
 * Агенты, чьи этапы-анализ можно выполнять параллельно (Fork-Join прогона).
 *
 * Только встроенные «читатели» главы: их ответ — JSON или отзыв, а не проза,
 * поэтому три параллельных ответа не смешиваются в общем буфере живого текста.
 * Свои агенты и любые этапы, правящие текст, идут последовательно.
 */
const FORK_ANALYSIS_AGENTS = new Set(['continuityChecker', 'betaReader', 'critic']);

/**
 * Есть ли у этапа доступный маршрут вызова: своя модель с ключом (у локальной —
 * с указанной моделью), иначе — активный ключ провайдера.
 *
 * Нужна форку: этап без маршрута гарантированно вернёт `needsExternal`, то есть
 * группа распадётся ещё до первого кадра. Такой этап дешевле не параллелить.
 */
export function hasStageRoute(stage: PipelineStage): boolean {
  const route = resolveStageModelRoute(stage);
  if (route.primary || route.fallback) {
    return hasRouteCredentials(route.primary) || hasRouteCredentials(route.fallback);
  }
  return hasActiveApiKey();
}

/**
 * Какие аналитические этапы можно выполнять одновременно.
 *
 * Условия жёсткие: этап включён, его агент — один из встроенных «читателей»,
 * канал этапа в этом прогоне именно `api`, и у этапа есть доступный маршрут.
 * Внешний этап (или этап с недоступной моделью) требует ручного ответа автора,
 * то есть паузы, и параллелить его не с чем — он только висел бы в группе.
 */
export function analysisStagesInApi(
  stages: PipelineStage[],
  runChannel: GenerationChannel
): PipelineStage[] {
  return stages.filter(
    stage =>
      stage.enabled &&
      stage.kind === 'analysis' &&
      FORK_ANALYSIS_AGENTS.has(stage.agentId) &&
      stageChannelForRun(stage, runChannel) === 'api' &&
      hasStageRoute(stage)
  );
}

/**
 * Прогон одного этапа пайплайна с учётом канала прогона и режима этапа:
 *  - `channel` (канал прогона) важнее per-stage режима: `api`/`external`
 *    форсируют канал для всех этапов, `pipeline` уважает `stage.mode`;
 *  - `external` — API не вызывается, возвращается `needsExternal` с готовым
 *    промптом для ручного выполнения во внешнем чате;
 *  - `api` — обычный вызов провайдера (если ключа нет и канал выбран явно —
 *    этап деградирует во внешний чат, чтобы не ронять прогон);
 *  - `auto` — пробуем API, а при ошибке лимита (429/402/`insufficient_quota`)
 *    отдаём `needsExternal`, чтобы пользователь выполнил этап бесплатно.
 */
export async function runStage(
  book: Book,
  chapterNumber: number,
  stage: PipelineStage,
  onToken?: TokenHandler,
  channel: GenerationChannel = DEFAULT_GENERATION_CHANNEL,
  opts: StageRunOptions = {}
): Promise<StageRunResult<StageOutput>> {
  const needsExternal = (reason: StageNeedsExternalReason = 'manual'): StageRunResult<StageOutput> => {
    const stagePrompt = buildExternalStagePrompt(book, stage, chapterNumber, {
      critiqueSummary: opts.critiqueSummary,
      runDirective: opts.runDirective,
    });
    // Шаблон обёртки внешнего промпта: per-agent → per-chat → глобальный → default.
    // Разрешение живёт в настройках, `buildExternalPrompt` остаётся чистым.
    // Берём выбранный чат напрямую: при деградации из API режим этапа всё ещё
    // `api`, и `stageExternalChatId` вернул бы null, потеряв выбор автора.
    const chatId = stage.externalChatId || DEFAULT_EXTERNAL_CHAT_ID;
    const prompt = buildExternalPrompt(stagePrompt.systemPrompt, stagePrompt.userPrompt, {
      template: useSettingsStore
        .getState()
        .getExternalPromptTemplate(chatId, stagePrompt.agentId),
      agentName: stagePrompt.agentName,
      chatName: chatId ? getExternalChat(chatId).name : undefined,
    });
    return {
      status: 'needsExternal',
      prompt,
      agentName: stagePrompt.agentName,
      agentId: stagePrompt.agentId,
      responseFormat: stagePrompt.responseFormat,
      reason,
    };
  };

  /**
   * Фактическая цель вызова: при сбое основной модели ответить может резерв.
   * Раннер получает её обратной связью (`CallRoute.onActualTarget`) и кладёт в
   * мету, иначе аналитика показывала бы основную модель, а расход считался бы
   * на резервную.
   */
  let actualTarget: CallTarget | undefined;
  const captureTarget = (target: CallTarget): void => {
    actualTarget = target;
  };

  /**
   * Успешный результат с метой провенанса. Маршрут разрешается тем же
   * `resolveCallRoute(resolveStageModelRoute(stage))`, что и в `runStageApi`,
   * поэтому «какая модель отвечала» не расходится с фактическим вызовом;
   * `target` уточняет его до реально ответившего провайдера.
   */
  const done = (result: StageOutput): StageRunResult<StageOutput> => ({
    status: 'done',
    result,
    meta: buildStageRunMeta(book, stage, {
      route: resolveCallRoute(resolveStageModelRoute(stage)),
      target: actualTarget,
      truncationSuspected: result.kind === 'prose' ? result.truncationSuspected : undefined,
    }),
  });

  // Вне «по пайплайну» канал прогона форсирует режим для всех этапов.
  const mode = channel === 'pipeline' ? stageMode(stage) : channel;
  if (mode === 'external') return needsExternal();

  // Модель этапа: если она выбрана, но недоступна (нет ключа, у локальной не
  // указана модель) — этап уходит во внешний чат с готовым промптом. Молча
  // подменять модель нельзя: оценка и факт разошлись бы.
  const stageRoute = resolveStageModelRoute(stage);
  const hasOwnModel = !!(stageRoute.primary || stageRoute.fallback);
  const ownModelAvailable =
    hasRouteCredentials(stageRoute.primary) || hasRouteCredentials(stageRoute.fallback);
  if (hasOwnModel && !ownModelAvailable) return needsExternal('model');

  if (mode === 'api') {
    // Режим «API» без ключа — не роняем прогон: этап уходит в ручной внешний
    // чат, как `auto` без ключа. Проверка не зависит от канала прогона: при
    // `pipeline` этап с режимом `api` раньше падал вместо паузы. Своя модель
    // этапа важнее глобального ключа.
    if (!hasOwnModel && !hasActiveApiKey()) return needsExternal('no-key');
    try {
      return done(await runStageApi(book, chapterNumber, stage, onToken, opts, captureTarget));
    } catch (error) {
      // Недоступная модель этапа — не «ошибка», а повод выполнить этап в чате.
      // Прерывание пользователя и прочие сбои пробрасываем как есть.
      if (isModelRouteUnavailable(error)) return needsExternal('model');
      throw error;
    }
  }

  // auto: API, при ошибке лимита или недоступной модели этапа — внешний чат.
  try {
    return done(await runStageApi(book, chapterNumber, stage, onToken, opts, captureTarget));
  } catch (error) {
    if (isQuotaError(error)) return needsExternal('quota');
    if (isModelRouteUnavailable(error)) return needsExternal('model');
    throw error;
  }
}
