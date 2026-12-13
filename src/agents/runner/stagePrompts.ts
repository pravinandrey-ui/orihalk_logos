/**
 * Единый сборщик промптов этапа пайплайна.
 *
 * Один и тот же код обслуживает три канала: API-прогон (`runStageApi`),
 * ручной внешний чат (`buildExternalStagePrompt`) и оценки стоимости
 * (`estimateStageCost`). Поэтому system- и user-промпт этапа не могут
 * разойтись между каналами — это и есть «паритет».
 *
 * Диспетчеризация здесь ровно одна — `switch` по `stage.agentId`. Свои агенты
 * уходят в `buildCustomAgentUserPrompt` (см. `customAgents.ts`).
 */

import { AgentConfig, isBuiltInAgentId } from '../../types/agent';
import { Book } from '../../types/book';
import { PipelineStage } from '../../types/pipeline';

import { findEffectiveAgentConfig, resolveAgentSystemPrompt } from './config';
import { applyPromptVariables } from '../../utils/promptVariables';
import { resolvePromptVariables } from '../../utils/chapterVolume';
import {
  buildCustomAgentUserPrompt,
  customAgentInputs,
  fallbackAgentConfig,
} from './customAgents';
import { buildStyleFeedbackBlock } from '../../utils/styleFeedback';
import {
  buildBetaReaderUserPrompt,
  buildContinuityCheckerUserPrompt,
  buildCriticUserPrompt,
  buildEditorUserPrompt,
  buildEntityExtractorUserPrompt,
  buildOutlinerUserPrompt,
  buildReviserUserPrompt,
  buildStablePromptPrefix,
  buildWriterUserPrompt,
  withTitleDirective,
} from './promptBuilders';

/**
 * Нейтральная сводка ревизии живёт рядом со сборщиком её промпта
 * (`promptBuilders.buildReviserUserPrompt`), а не здесь: пустой паспорт правок
 * обязан резолвиться в одном месте для API и для внешнего чата.
 */

interface StagePromptOptions {
  /** Готовая сводка «паспорта правок» для ревизии (см. `utils/revisionBrief`). */
  critiqueSummary?: string;
  /** Уже посчитанный system-промпт этапа — экономит повторный резолв. */
  systemPrompt?: string;
  /**
   * «Указание на прогон»: сессионное влияние автора. Приезжает опцией, а не
   * глобалом, иначе ручной запуск этапа получил бы указание чужого прогона.
   */
  runDirective?: string;
  /**
   * Текст главы вместо того, что лежит в книге. Нужен только оценке стоимости:
   * главы, которую этап обработает, ещё нет, а вход без её текста занижен в разы
   * (Хранитель мира получает всю главу). Сборщик остаётся один — оценка идёт тем
   * же путём, меняется только вход.
   */
  chapterTextOverride?: string;
}

/**
 * Эффективный конфиг этапа или `undefined`, если агент удалён/неизвестен.
 * Тихая подмена другим агентом живёт только в местах вызова — здесь честный
 * `undefined`, чтобы валидатор мог предупредить до запуска.
 */
export function resolveStageAgent(stage: PipelineStage, book: Book): AgentConfig | undefined {
  return findEffectiveAgentConfig(stage.agentId, book);
}

/** Встроенный ли этап: конфиг помечен `builtIn` и id входит в реестр. */
export function isBuiltInStage(stage: PipelineStage, config?: AgentConfig): boolean {
  return !!config && config.builtIn === true && isBuiltInAgentId(stage.agentId);
}

/** Системный промпт этапа: эффективный конфиг + подстановка книжных величин. */
export function buildStageSystemPrompt(book: Book, stage: PipelineStage): string {
  const config = resolveStageAgent(stage, book);
  if (!config) return '';
  return resolveAgentSystemPrompt(config, book);
}

/**
 * Разложенный промпт этапа: system, стабильный префикс и изменчивое тело.
 *
 * Зачем разложение, если есть целый `user`: провайдеры кэшируют только общее
 * начало запроса. Anthropic дополнительно требует явный `cache_control` на
 * границе префикса, поэтому граница должна быть известна транспорту, а не
 * угадываться по тексту промпта. `user = joinBlocks([stablePrefix, body])` —
 * склейка ровно та же, что внутри билдера, поэтому внешний чат и оценка
 * стоимости продолжают получать целый `user` без изменений.
 */
export interface StagePromptParts {
  system: string;
  /** Кэшируемое начало задания (ориентиры, стиль, аудитория). Может быть пустым. */
  stablePrefix: string;
  /** Всё, что меняется от главы к главе. */
  body: string;
  /** Целый user-промпт: `stablePrefix` + `body`. */
  user: string;
}

/** Единственный сборщик этапа, разложенный на стабильную и изменчивую части. */
export function buildStagePromptParts(
  book: Book,
  stage: PipelineStage,
  chapterNumber: number,
  opts: StagePromptOptions = {}
): StagePromptParts {
  const system = opts.systemPrompt ?? buildStageSystemPrompt(book, stage);
  const user = buildStageUserPrompt(book, stage, chapterNumber, { ...opts, systemPrompt: system });
  const config = resolveStageAgent(stage, book);
  // Пустой префикс — честный ответ: у своего агента и у агента, который получает
  // только контекст и текст главы, кэшировать нечего.
  const stablePrefix =
    config && isBuiltInStage(stage, config) && isBuiltInAgentId(stage.agentId)
      ? buildStablePromptPrefix(book, stage.agentId)
      : '';
  const body =
    stablePrefix && user.startsWith(stablePrefix)
      ? user.slice(stablePrefix.length).replace(/^\n+/, '')
      : user;
  return { system, stablePrefix, body, user };
}

/**
 * User-промпт этапа — единственный `switch` по `agentId` для всех встроенных
 * агентов. Свой агент собирается тем же билдером, что и в API-пути.
 */
export function buildStageUserPrompt(
  book: Book,
  stage: PipelineStage,
  chapterNumber: number,
  opts: StagePromptOptions = {}
): string {
  // Паритет каналов: внешний чат подставлял `{{…}}` в user-промпт, а API —
  // нет. Подстановка живёт здесь, в единственном сборщике, поэтому оба канала
  // получают один текст.
  return applyPromptVariables(
    buildStageUserPromptRaw(book, stage, chapterNumber, opts),
    resolvePromptVariables(book)
  );
}

function buildStageUserPromptRaw(
  book: Book,
  stage: PipelineStage,
  chapterNumber: number,
  opts: StagePromptOptions = {}
): string {
  const config = resolveStageAgent(stage, book);
  const chapter = book.chapters.find(ch => ch.number === chapterNumber);
  const systemPrompt = opts.systemPrompt ?? buildStageSystemPrompt(book, stage);

  if (!isBuiltInStage(stage, config)) {
    // Удалённый агент не должен ронять весь прогон: собираем промпт заглушкой,
    // а о самом факте сообщает валидатор пайплайна до запуска.
    const custom = config ?? fallbackAgentConfig(stage.agentId);
    const base = buildCustomAgentUserPrompt(custom, {
      // Блоки входа — из `customAgentInputs`: тот же набор, что в ручном запуске
      // и во внешнем чате, поэтому режимы входа не расходятся по каналам.
      ...customAgentInputs(book, custom, chapterNumber, chapter),
      task: custom.customTaskHint,
    });
    // Свой агент на этапе ревизии обязан видеть те же замечания, что и штатный:
    // иначе выбранный автором паспорт и метки стиля молча терялись.
    if (stage.kind !== 'revision') return base;
    const passport = (opts.critiqueSummary || '').trim();
    const styleBlock = buildStyleFeedbackBlock(chapter);
    return [
      base,
      passport ? `[ПАСПОРТ ПРАВОК]\n${passport}` : '',
      styleBlock,
    ]
      .filter(Boolean)
      .join('\n\n---\n');
  }

  const chapterContent = opts.chapterTextOverride ?? chapter?.content ?? '';

  switch (stage.agentId) {
    case 'outliner':
      return withTitleDirective(
        systemPrompt,
        buildOutlinerUserPrompt(book, chapterNumber, undefined, opts.runDirective)
      );
    case 'writer':
      return buildWriterUserPrompt(book, chapterNumber, chapter?.plan || '', opts.runDirective);
    case 'editor':
      // Номер главы нужен, чтобы редактор увидел метки автора именно этой главы.
      return buildEditorUserPrompt(book, chapterContent, chapterNumber);
    case 'entityExtractor':
      return buildEntityExtractorUserPrompt(book, chapterContent, chapterNumber);
    case 'continuityChecker':
      return buildContinuityCheckerUserPrompt(book, chapterContent, chapterNumber);
    case 'betaReader':
      return buildBetaReaderUserPrompt(book, chapterContent);
    case 'critic':
      return buildCriticUserPrompt(book, chapterContent, chapterNumber);
    case 'reviser':
      // Пустой «паспорт правок» резолвит сам билдер (`resolveReviserCritique`):
      // второй фолбэк здесь означал бы второй ответ на вопрос «что делать без
      // замечаний» — и API-путь раннера уже отвечал на него иначе.
      return buildReviserUserPrompt(
        chapterContent,
        opts.critiqueSummary || '',
        book,
        chapterNumber,
        opts.runDirective
      );
    default:
      // Неизвестный встроенный id — не подменяем его бета-читателем молча:
      // такой этап должен быть поймана валидатором (`agent-missing`).
      throw new Error(
        `Неизвестный встроенный агент этапа: «${stage.agentId}». Проверьте пайплайн.`
      );
  }
}

