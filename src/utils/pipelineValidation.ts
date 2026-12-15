/**
 * Проверка пайплайна до запуска: битые ссылки на агентов, несовместимые
 * `kind`/формат/входные данные, порядок этапов, дубли и неизвестные
 * плейсхолдеры.
 *
 * Модуль не бросает исключений и не блокирует запуск: это предупреждение
 * пользователю, а не гейт. Агенты и книга передаются аргументами; доступность
 * маршрута модели считается через `hasCredentials` (по умолчанию — настройки
 * API), поэтому тесты могут подставить свою проверку.
 */

import { AgentConfig, inputModeHasChapterText, isBuiltInAgentId } from '../types/agent';
import { Book } from '../types/book';
import {
  GENERATION_CHANNEL_LABELS,
  PIPELINE_STAGE_KIND_LABELS,
  PipelineStage,
  PipelineStageKind,
  StageModelRoute,
} from '../types/pipeline';
import { PROMPT_VARIABLES } from '../utils/promptVariables';
import { ROUTE_PROVIDER_LABELS, hasRouteCredentials } from '../utils/stageModelRouting';
import { AGENT_CONTRACTS, customInputBlocks } from '../agents/runner/stageContracts';
import { SCHEMA_LABELS, isSchemaId } from '../agents/schemaRegistry';
import { useSettingsStore } from '../stores/useSettingsStore';

export type PipelineIssueSeverity = 'error' | 'warning' | 'info';

export interface PipelineIssue {
  code: string;
  severity: PipelineIssueSeverity;
  /** Человекочитаемый текст без англицизмов и «упс». */
  message: string;
  /** id этапа-источника (для кнопки «Показать этап»). */
  stageId?: string;
  /** Подпись этапа на момент проверки (этап могли переименовать после). */
  stageLabel?: string;
}

export interface PipelineHealth {
  issues: PipelineIssue[];
  errors: number;
  warnings: number;
  infos: number;
  /** true — замечаний нет вовсе. */
  ok: boolean;
}

/** Подписи типов этапа — из общего реестра, а не локальная копия. */
const KIND_LABELS = PIPELINE_STAGE_KIND_LABELS;

/** Этапы, на которых агенту нужен именно текст главы. */
const CHAPTER_TEXT_KINDS: PipelineStageKind[] = ['world', 'analysis', 'revision'];

const KNOWN_VARIABLES = new Set(PROMPT_VARIABLES.map(variable => variable.token));

/** Все `{{…}}` в тексте промпта, включая незнакомые. */
function extractPlaceholders(text: string): string[] {
  const found: string[] = [];
  const re = /\{\{[^{}]*\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text || '')) !== null) found.push(match[0]);
  return found;
}

function isBuiltIn(config: AgentConfig | undefined): boolean {
  return !!config && config.builtIn === true;
}

/**
 * Совпадают ли основная модель этапа и его резерв. Модель не задана — значит
 * берётся модель провайдера из настроек, поэтому «оба поля пустые» при одном
 * провайдере тоже совпадение.
 */
function sameStageRoute(a: StageModelRoute, b: StageModelRoute): boolean {
  return a.provider === b.provider && (a.model?.trim() || '') === (b.model?.trim() || '');
}

interface PipelineValidationOptions {
  /**
   * Проверка доступности маршрута модели. По умолчанию — реальные настройки API;
   * тесты передают свою, чтобы не поднимать стор.
   */
  hasCredentials?: (route: StageModelRoute) => boolean;
  /**
   * Есть ли ключ у активного провайдера. Проверяет ручной/API-канал, когда у
   * этапа нет своей модели. По умолчанию читает настройки; тесты подставляют свою.
   */
  hasApiKey?: () => boolean;
}

/** Ключ активного провайдера — без исключений на рендере панели здоровья. */
function activeApiKeyAvailable(): boolean {
  try {
    const { getActiveConfig, hasKeyForProvider } = useSettingsStore.getState();
    return hasKeyForProvider(getActiveConfig().provider);
  } catch {
    return false;
  }
}

/**
 * Проверяет пайплайн. `overrides` — системные промпты этапов, если они уже
 * известны вызывающему (книга или пресет); отсутствие промпта просто отключает
 * проверки по тексту.
 */
export function validatePipeline(
  stages: PipelineStage[],
  configs: Record<string, AgentConfig>,
  book?: Book | null,
  overrides?: Record<string, string>,
  options: PipelineValidationOptions = {}
): PipelineHealth {
  const issues: PipelineIssue[] = [];
  const hasCredentials = options.hasCredentials ?? hasRouteCredentials;
  const hasApiKey = options.hasApiKey ?? activeApiKeyAvailable;

  const push = (
    code: string,
    severity: PipelineIssueSeverity,
    message: string,
    stage?: PipelineStage
  ) => {
    issues.push({
      code,
      severity,
      message,
      stageId: stage?.id,
      stageLabel: stage?.label,
    });
  };

  const seenAgents = new Map<string, PipelineStage[]>();

  for (const stage of stages) {
    const config = configs[stage.agentId];
    const kindLabel = KIND_LABELS[stage.kind];

    // 1. Агент этапа существует.
    if (!config) {
      push(
        'agent-missing',
        'error',
        `Этап «${stage.label}»: агент «${stage.agentId}» не найден. Выберите другого агента.`,
        stage
      );
      continue;
    }

    seenAgents.set(stage.agentId, [...(seenAgents.get(stage.agentId) || []), stage]);

    // 2. Формат ответа совместим с типом этапа.
    if (stage.kind === 'world' && config.responseFormat === 'text') {
      push(
        'kind-format-mismatch',
        'error',
        `Этап «${stage.label}»: «Мир» требует JSON-агента, а «${config.name}» отвечает текстом.`,
        stage
      );
    }
    // Ревизия у **своего** агента из этого правила исключена: при выбранной
    // схеме текст правки берётся из поля ответа (`revisionTextFrom`), а риск
    // («схема без текста остановит этап») называет отдельная подсказка
    // `custom-schema-on-revision`. Встроенный JSON-агент (Критик) текста правки
    // отдать не может — для него ошибка остаётся.
    const jsonOnTextStage =
      config.responseFormat === 'json' &&
      (stage.kind === 'plan' ||
        stage.kind === 'prose' ||
        (stage.kind === 'revision' && isBuiltIn(config)));
    if (jsonOnTextStage) {
      push(
        'kind-format-mismatch',
        'error',
        `Этап «${stage.label}» (${kindLabel}): JSON-агент «${config.name}» не может отдать ${kindLabel.toLowerCase()}.`,
        stage
      );
    }

    // 2b. Встроенный агент умеет отдавать только свои типы результата.
    //
    // Это ошибка, а не совет: несовпадение `kind` гарантированно теряет
    // результат (писатель на «Анализе» ответил бы прозой, а прогон ждал текст
    // отзыва), поэтому причина видна **до** запуска. Контракт живёт в
    // `AGENT_CONTRACTS` — один на все каналы.
    if (isBuiltIn(config) && isBuiltInAgentId(stage.agentId)) {
      const compat = AGENT_CONTRACTS[stage.agentId].kindCompat;
      if (!compat.includes(stage.kind)) {
        push(
          'agent-kind-mismatch',
          'error',
          `Этап «${stage.label}» (${kindLabel}): агент «${config.name}» не выдаёт такой результат — он рассчитан на: ${compat
            .map(kind => KIND_LABELS[kind])
            .join(', ')}. Результат этапа не сохранится.`,
          stage
        );
      }
    }

    // 2c. Формат ответа встроенного агента обязан совпадать с его контрактом.
    // Контракт — обещание входа/выхода; правка формата в карточке агента без
    // правки раннера гарантированно теряет результат этапа.
    if (isBuiltIn(config) && isBuiltInAgentId(stage.agentId)) {
      const contract = AGENT_CONTRACTS[stage.agentId];
      if (contract && config.responseFormat !== contract.responseFormat) {
        push(
          'builtin-contract-mismatch',
          'error',
          `Этап «${stage.label}»: формат ответа агента «${config.name}» расходится с его контрактом. Сбросьте агента к дефолту или замените его.`,
          stage
        );
      }
    }

    // 2d. Канал этапа не должен быть невидимым выбором. `auto` тихо решает по
    // наличию ключа, а `api` без ключа деградирует во внешний чат — оба факта
    // автор видит до запуска, а не по странному поведению во время прогона.
    if (stage.mode === 'auto') {
      push(
        'auto-channel-conditional',
        'info',
        `Этап «${stage.label}»: режим «Авто» выберет API, если есть ключ, иначе внешний чат.`,
        stage
      );
    }

    // 3. Свой агент на этапе, которому нужен текст главы, должен его получать.
    if (
      !isBuiltIn(config) &&
      CHAPTER_TEXT_KINDS.includes(stage.kind) &&
      !inputModeHasChapterText(config.inputMode || 'context')
    ) {
      push(
        'input-mode-gap',
        'error',
        `Этап «${stage.label}»: агент «${config.name}» не увидит текст главы — выберите режим «Текст текущей главы» или «Контекст + текст главы».`,
        stage
      );
    }

    // 4. Пустые поля этапа.
    if (!stage.label.trim()) push('empty-label', 'warning', 'У этапа не задано название.', stage);
    const prompt = overrides?.[stage.id] ?? stage.systemPromptOverride ?? config.systemPrompt;
    if (!prompt || !prompt.trim()) {
      push(
        'empty-prompt',
        'warning',
        `Этап «${stage.label}»: системный промпт пуст.`,
        stage
      );
    }

    // 5. Незнакомые плейсхолдеры.
    for (const token of extractPlaceholders(prompt || '')) {
      if (KNOWN_VARIABLES.has(token)) continue;
      push(
        'unknown-placeholder',
        'warning',
        `Этап «${stage.label}»: незнакомый плейсхолдер ${token} — он останется в промпте как есть.`,
        stage
      );
    }

    // 6. Промпт обещает данные, которых режим входа не подаёт.
    if (!isBuiltIn(config)) {
      // У своего агента режим входа и есть контракт данных: блоки объявляет
      // `customInputBlocks`, поэтому проверка не дублирует список режимов.
      const blocks = new Set(customInputBlocks(config.inputMode || 'context'));
      const mentions = (re: RegExp) => re.test(prompt || '');
      if (mentions(/Библи|канон/i) && !blocks.has('context')) {
        push(
          'prompt-mentions-missing-data',
          'warning',
          `Этап «${stage.label}»: промпт говорит о Библии, но режим входа её не подаёт.`,
          stage
        );
      }
      if (mentions(/план главы/i) && !blocks.has('plan')) {
        push(
          'prompt-mentions-missing-data',
          'warning',
          `Этап «${stage.label}»: промпт говорит о плане главы, но режим входа его не подаёт.`,
          stage
        );
      }
      if (mentions(/текст главы/i) && !blocks.has('chapter')) {
        push(
          'prompt-mentions-missing-data',
          'warning',
          `Этап «${stage.label}»: промпт говорит о тексте главы, но режим входа его не подаёт.`,
          stage
        );
      }
      // 7. Свой JSON-агент вне «Мира»: по факту данных, а не по общему правилу.
      //
      // Со схемой подсказка `custom-json-no-schema` молчит: ответ проверяется.
      // На ревизии вместо неё — честное предупреждение о ветке, где этап
      // остановится, если в ответе нет текста правки.
      if (config.responseFormat === 'json' && stage.kind !== 'world') {
        const chosenSchema = isSchemaId(config.schemaId) ? config.schemaId : undefined;
        if (!chosenSchema) {
          push(
            'custom-json-no-schema',
            'info',
            `Этап «${stage.label}»: JSON очищается от обёрток, но не проверяется — схема не выбрана. Выберите схему в редакторе агента.`,
            stage
          );
        } else if (stage.kind === 'revision') {
          push(
            'custom-schema-on-revision',
            'info',
            `Этап «${stage.label}»: схема «${SCHEMA_LABELS[chosenSchema]}» проверяет ответ, а текстом правки считается поле prose (затем revision, text, content, revised). Без этого поля этап остановится.`,
            stage
          );
        }
      }
    }

    // 8. Модель этапа: выбран провайдер без ключа (у локальной — без модели).
    for (const [route, isReserve] of [
      [stage.model, false],
      [stage.fallbackModel, true],
    ] as const) {
      if (!route || hasCredentials(route)) continue;
      const providerLabel = ROUTE_PROVIDER_LABELS[route.provider];
      push(
        'stage-model-unavailable',
        'warning',
        route.provider === 'local'
          ? `Этап «${stage.label}»: выбрана модель локальной LLM${isReserve ? ' (резерв)' : ''}, но она не указана в настройках — этап уйдёт во внешний чат.`
          : `Этап «${stage.label}»: у провайдера ${providerLabel} нет ключа${isReserve ? ' для резерва' : ''} — этап уйдёт во внешний чат.`,
        stage
      );
    }

    // 9. Резерв, совпадающий с основной моделью, бесполезен — предупреждаем.
    if (stage.model && stage.fallbackModel && sameStageRoute(stage.model, stage.fallbackModel)) {
      push(
        'stage-model-same-as-fallback',
        'warning',
        `Этап «${stage.label}»: резерв совпадает с основной моделью — при сбое резерв не сработает.`,
        stage
      );
    }
  }

  const enabled = stages.filter(stage => stage.enabled);
  const enabledKinds = enabled.map(stage => stage.kind);

  // 8. Отсутствие прозы — не всегда ошибка.
  //
  // Контур «Я пишу сам» (`data/pipelines.ts`, пресет `assist`) состоит только из
  // помощников: главу пишет автор, поэтому этапа `prose` в нём нет вовсе — и это
  // норма, а не опечатка. Ошибка остаётся там, где этап **объявлен**, но
  // выключен: в контуре, который должен писать текст, это тихая поломка.
  if (enabled.length > 0 && !enabledKinds.includes('prose')) {
    const declaredProse = stages.some(stage => stage.kind === 'prose');
    if (declaredProse) {
      push(
        'no-prose-stage',
        'error',
        'Этап «Текст» выключен: прогон не напишет главу. Включите его или выберите контур «Я пишу сам».'
      );
    } else {
      push(
        'no-prose-stage',
        'info',
        'Контур помощников: главу пишет автор, агенты только советуют и проверяют.'
      );
    }
  }

  // 8b. Проза без плана — усечённый контур: писатель получает сразу текст
  // задания и повторяет шаблон прошлой главы. «Я пишу сам» сюда не попадает:
  // там прозы нет вовсе, и ветка выше уже назвала это контуром помощников.
  if (enabledKinds.includes('prose') && !enabledKinds.includes('plan')) {
    push(
      'no-plan-stage',
      'warning',
      'Этап «План» отсутствует: глава уйдёт в текст без плана и может повторить прошлую. Полный контур включает «План».'
    );
  }

  // 9. Порядок этапов.
  const firstProse = enabled.findIndex(stage => stage.kind === 'prose');
  const firstPlan = enabled.findIndex(stage => stage.kind === 'plan');
  const firstWorld = enabled.findIndex(stage => stage.kind === 'world');

  // Все этапы выключены — прогон не сделает ничего; это ошибка, а не «пусто».
  if (stages.length > 0 && enabled.length === 0) {
    push(
      'all-stages-disabled',
      'error',
      'Все этапы выключены: прогон не выполнит ни одного шага. Включите хотя бы «Текст».'
    );
  }

  // Два «Текста»: второй перезапишет первый, токены потратятся дважды.
  const proseCount = enabledKinds.filter(kind => kind === 'prose').length;
  if (proseCount > 1) {
    push(
      'multiple-prose-stages',
      'error',
      'Этапов «Текст» больше одного: каждый следующий перепишет главу. Оставьте один.'
    );
  }

  // Анализ/ревизия/«Мир» до текста работают с пустой главой: результат бесполезен.
  if (firstProse > 0) {
    const early = enabled
      .slice(0, firstProse)
      .filter(stage => stage.kind === 'analysis' || stage.kind === 'revision' || stage.kind === 'world');
    if (early.length > 0) {
      push(
        'work-before-prose',
        'warning',
        `Этапы до «Текста» (${early.map(stage => stage.label).join(', ')}) увидят пустую главу. Поставьте их после текста.`
      );
    }
  }
  // «Мир» обязан стоять после *последнего* этапа, правящего текст: и «Ревизия»
  // (`reviser`), и «Редактура» (`editor`) имеют один и тот же `kind: 'revision'`,
  // поэтому проверка «первый revision» путала редактуру с ревизией и давала
  // неустранимое предупреждение (совет совпадал с условием).
  const lastRevision = enabled.map(stage => stage.kind).lastIndexOf('revision');

  if (firstProse >= 0 && firstPlan > firstProse) {
    push(
      'plan-after-prose',
      'warning',
      'План идёт после текста: глава напишется без утверждённого плана.'
    );
  }
  if (firstWorld >= 0 && lastRevision >= 0 && lastRevision > firstWorld) {
    push(
      'world-before-revision',
      'warning',
      '«Мир» идёт раньше этапа, который правит текст: Библия останется на доработочном тексте. Поставьте «Мир» после последнего такого этапа.'
    );
  }
  if (lastRevision >= 0 && firstWorld < 0) {
    push(
      'world-disabled-revision',
      'warning',
      'Ревизия есть, а «Мир» отключён: изменения текста не попадут в Библию.'
    );
  }

  // «Редактура» — чистовая полировка слога: она обязана идти после правок по
  // замечаниям, иначе ревизия перепишет текст и полировка пропадёт. Сравниваем
  // позиции по `agentId`: `kind` у обоих этапов один (`revision`).
  const editorIndex = enabled.findIndex(stage => stage.agentId === 'editor');
  const reviserIndex = enabled.findIndex(stage => stage.agentId === 'reviser');
  if (editorIndex >= 0 && reviserIndex >= 0 && editorIndex < reviserIndex) {
    push(
      'editor-before-revision',
      'warning',
      'Редактура стоит раньше ревизии: полировка будет затёрта правками по замечаниям. Поставьте редактуру после ревизии.',
      enabled[editorIndex]
    );
  }

  // 10. Канал прогона книги перекрывает режимы этапов. Поле осталось от старых
  // книг и больше не пишется, но если оно есть — это не тихий дефолт, а
  // предупреждение с кнопкой сброса в панели.
  const runChannel = book?.generationConfig?.channel;
  if (runChannel === 'api' || runChannel === 'external') {
    push(
      'run-channel-overrides-stages',
      'warning',
      `У книги выбран канал «${GENERATION_CHANNEL_LABELS[runChannel]}»: режимы этапов игнорируются.`
    );
  }
  // Ручной канал API без ключа не «тихо подождёт»: прогон деградирует в чат на
  // каждом этапе. Это предупреждение, а не ошибка: книга может быть настроена
  // позже, а панель здоровья уже показывает причину.
  if (runChannel === 'api' && !hasApiKey()) {
    push(
      'run-channel-no-key',
      'warning',
      'У книги принудительно выбран API, но ключа активного провайдера нет: этапы уйдут во внешний чат.'
    );
  }

  // 11. Один агент на нескольких этапах.
  for (const [agentId, agentStages] of seenAgents) {
    if (agentStages.length < 2) continue;
    push(
      'duplicate-agent',
      'warning',
      `Агент «${configs[agentId]?.name || agentId}» используется на нескольких этапах (${agentStages
        .map(s => `«${s.label}»`)
        .join(', ')}).`,
      agentStages[agentStages.length - 1]
    );
  }

  // 12. Override есть только в глобальном пресете — книга его не прочитает.
  if (book && Object.keys(overrides || {}).length > 0) {
    const bookOverrides = new Set(
      (book.pipeline?.stages || [])
        .filter(stage => stage.systemPromptOverride)
        .map(stage => stage.id)
    );
    for (const stage of stages) {
      if (!overrides?.[stage.id]) continue;
      if (bookOverrides.has(stage.id)) continue;
      push(
        'global-override-ignored',
        'warning',
        `Этап «${stage.label}»: промпт переопределён только в глобальном пресете. Пока книга не имеет своего пайплайна, действует этот промпт — закрепите его за книгой.`,
        stage
      );
    }
  }

  const errors = issues.filter(i => i.severity === 'error').length;
  const warnings = issues.filter(i => i.severity === 'warning').length;
  const infos = issues.filter(i => i.severity === 'info').length;

  return { issues, errors, warnings, infos, ok: issues.length === 0 };
}

/**
 * Гейт непрерывной генерации: обычная проверка плюс требование полноценного
 * контура. Непрерывный прогон пишет главы сам, поэтому контур «только проверки»
 * или «только Библия» здесь не годится — это не генерация, а инструмент по
 * запросу (диалог всё равно покажет ошибку и не даст запустить).
 *
 * Отсутствие «Плана» остаётся **предупреждением** из `validatePipeline`: у
 * авторского/своего контура плана может не быть вовсе, и text-only сценарии
 * обязаны продолжать работать. Здесь мы не усиливаем это правило.
 */
export function validateContinuousPipeline(
  stages: PipelineStage[],
  configs: Record<string, AgentConfig>,
  book?: Book | null,
  overrides?: Record<string, string>,
  options: PipelineValidationOptions = {}
): PipelineHealth {
  const base = validatePipeline(stages, configs, book, overrides, options);
  const extra: PipelineIssue[] = [];
  const enabled = stages.filter(stage => stage.enabled);
  const hasApiKey = options.hasApiKey ?? activeApiKeyAvailable;

  const add = (code: string, severity: PipelineIssueSeverity, message: string) => {
    extra.push({ code, severity, message });
  };

  if (enabled.length === 0) {
    add(
      'continuous-empty-contour',
      'error',
      'Непрерывной генерации нечего выполнять: в пайплайне нет включённых этапов.'
    );
  } else if (!enabled.some(stage => stage.kind === 'prose')) {
    add(
      'continuous-no-prose',
      'error',
      'Этот контур не пишет текст: он подходит для проверок по запросу, но не для непрерывной генерации. Выберите контур с этапом «Текст».'
    );
  } else {
    // Текст без проверок и без Хранителя мира — усечённый прогон: результат
    // не проверен и не попал в Библию. Предупреждаем, но не блокируем: автор
    // сознательно выбрал «Черновик», а text-only сценарии должны работать.
    if (!enabled.some(stage => stage.kind === 'analysis')) {
      add(
        'continuous-no-review',
        'warning',
        'В контуре нет проверок: текст не получит ни критики, ни отзыва читателя.'
      );
    }
    if (!enabled.some(stage => stage.kind === 'world')) {
      add(
        'continuous-no-world',
        'warning',
        'В контуре нет этапа «Мир»: изменения текста не попадут в Библию автоматически.'
      );
    }
  }

  // Принудительный API-канал без ключа — уже не «деградация», а системный
  // обман интерфейса: все этапы уйдут в чат, хотя кнопка обещала API.
  if (book?.generationConfig?.channel === 'api' && !hasApiKey()) {
    add(
      'continuous-forced-api-no-key',
      'error',
      'Для непрерывной генерации выбран API, но ключ активного провайдера не задан. Укажите ключ или выберите канал «По пайплайну».'
    );
  }

  const issues = [...base.issues, ...extra];
  const errors = issues.filter(issue => issue.severity === 'error').length;
  const warnings = issues.filter(issue => issue.severity === 'warning').length;
  const infos = issues.filter(issue => issue.severity === 'info').length;
  return { issues, errors, warnings, infos, ok: issues.length === 0 };
}
