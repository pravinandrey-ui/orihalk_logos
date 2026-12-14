/**
 * Пары «служебный агент ↔ внешний чат»: готовый промпт + разбор ответа.
 *
 * У каждого служебного агента API и чат берут **один** user-билдер, поэтому
 * расхождение текста задания снова станет невозможным, а не «договорённостью».
 * Парсеры — те же Zod-схемы и те же нормализаторы, что у API-ветки: иначе
 * «одинаковый результат» двух каналов был бы обещанием.
 *
 * Модуль чистый: никакого React и обращений к стору книги.
 */
import type { Book } from '../../types/book';
import type { SeriesContext } from '../../types/series';
import type { FinaleAuditResult, FinaleMode, FinalePlanResult } from '../../types/finale';
import type { BibleCompactionResult } from '../../types/agent';
import type { ChapterStyleFeedback } from '../../types/styleFeedback';
import { DEFAULT_EXTERNAL_CHAT_ID } from '../../data/externalChats';
import { normalizeMaxOpenThreads } from '../../types/finale';
import { getEffectiveAgentConfig, resolveAgentSystemPrompt } from './config';
import { wrapExternalPrompt, type MetaExternalPrompt } from './metaChannels';
import {
  buildFinaleAuditUserPrompt,
  buildFinalePlanUserPrompt,
  parseFinaleAuditAnswer,
  parseFinalePlanAnswer,
} from './finaleAgents';
import { runDeterministicFinaleAudit } from '../../utils/finaleControl';
import {
  buildBibleCompactionUserPrompt,
  entityKindLabel,
  parseBibleCompactionAnswer,
  type CompactableEntity,
  type EntityKind,
} from './bibleCompactor';
import {
  buildStyleSecretaryUserPrompt,
  parseStyleSecretaryAnswer,
  type StyleSecretaryResult,
} from './styleAgents';
import {
  buildChapterMetaExternalPrompt,
  buildChapterMetaUserPrompt,
  parseChapterMetaAnswer,
  type ChapterMeta,
} from './chapterMetaAgent';
import { applyPromptVariables } from '../../utils/promptVariables';
import { resolvePromptVariables } from '../../utils/chapterVolume';
import type { Chapter } from '../../types/book';

/** Задача служебного агента для чата: промпт, обёртка и разбор того же ответа. */
export interface MetaChatTask<T> extends MetaExternalPrompt {
  responseFormat: 'json';
  parse: (raw: string) => T | null;
}

function jsonTask<T>(
  prompt: MetaExternalPrompt,
  parse: (raw: string) => T | null
): MetaChatTask<T> {
  return { ...prompt, responseFormat: 'json', parse };
}

/** Финализатор: план завершения книги. */
export function buildFinalizerChatTask(
  book: Book,
  mode: FinaleMode,
  maxOpenThreads: number,
  chatIdOrSeries: string | SeriesContext | null = DEFAULT_EXTERNAL_CHAT_ID,
  seriesArg?: SeriesContext | null
): MetaChatTask<FinalePlanResult> {
  const chatId = typeof chatIdOrSeries === 'string' ? chatIdOrSeries : DEFAULT_EXTERNAL_CHAT_ID;
  const series = typeof chatIdOrSeries === 'string' ? seriesArg : chatIdOrSeries;
  const agent = getEffectiveAgentConfig('finalizer', book);
  const threads = normalizeMaxOpenThreads(maxOpenThreads);
  return jsonTask(
    wrapExternalPrompt(
      'finalizer',
      agent.name,
      resolveAgentSystemPrompt(agent, book),
      buildFinalePlanUserPrompt(book, mode, threads, series),
      chatId
    ),
    raw => parseFinalePlanAnswer(raw, book, mode, threads, series)
  );
}

/** Аудитор финала: ИИ-оценка логичности поверх локального отчёта. */
export function buildFinaleAuditChatTask(
  book: Book,
  mode: FinaleMode,
  maxOpenThreads: number,
  chatIdOrSeries: string | SeriesContext | null = DEFAULT_EXTERNAL_CHAT_ID,
  seriesArg?: SeriesContext | null
): MetaChatTask<FinaleAuditResult> {
  const chatId = typeof chatIdOrSeries === 'string' ? chatIdOrSeries : DEFAULT_EXTERNAL_CHAT_ID;
  const series = typeof chatIdOrSeries === 'string' ? seriesArg : chatIdOrSeries;
  const agent = getEffectiveAgentConfig('finaleAuditor', book);
  const threads = normalizeMaxOpenThreads(maxOpenThreads);
  const deterministic = runDeterministicFinaleAudit(book, mode, threads, series);
  return jsonTask(
    wrapExternalPrompt(
      'finaleAuditor',
      agent.name,
      resolveAgentSystemPrompt(agent, book),
      buildFinaleAuditUserPrompt(book, mode, threads, deterministic, series),
      chatId
    ),
    raw => parseFinaleAuditAnswer(raw, book, mode, threads, series)
  );
}

/** Сжатие Библии: одна сущность — одна задача чата. */
export function buildBibleCompactorChatTask(
  book: Book,
  entity: CompactableEntity,
  entityType: EntityKind,
  chatId: string = DEFAULT_EXTERNAL_CHAT_ID
): MetaChatTask<BibleCompactionResult> {
  const agent = getEffectiveAgentConfig('bibleCompactor', book);
  return jsonTask(
    wrapExternalPrompt(
      'bibleCompactor',
      `Сжатие Библии: ${entityKindLabel(entityType).toLowerCase()} «${entity.name}»`,
      resolveAgentSystemPrompt(agent, book),
      buildBibleCompactionUserPrompt(entity, entityType),
      chatId
    ),
    parseBibleCompactionAnswer
  );
}

/** Секретарь стиля: метки главы → правила книги. */
export function buildStyleSecretaryChatTask(
  book: Book,
  chapter: Chapter,
  chatId: string = DEFAULT_EXTERNAL_CHAT_ID
): MetaChatTask<StyleSecretaryResult> {
  const agent = getEffectiveAgentConfig('styleSecretary', book);
  return jsonTask(
    wrapExternalPrompt(
      'styleSecretary',
      agent.name,
      resolveAgentSystemPrompt(agent, book),
      buildStyleSecretaryUserPrompt(book, chapter),
      chatId
    ),
    raw =>
      parseStyleSecretaryAnswer(raw, chapter.styleFeedback as ChapterStyleFeedback | undefined, {
        rules: book.styleConfig?.styleRules,
        avoid: book.styleConfig?.styleAvoid,
      })
  );
}

/**
 * Паспорт главы: промпт собирает сам агент (`buildChapterMetaExternalPrompt`),
 * здесь только обёртка и разбор — чтобы пара не жила в двух местах.
 */
export function buildChapterMetaChatTask(
  book: Book,
  chapter: Chapter,
  ideasCount: number,
  chatId: string = DEFAULT_EXTERNAL_CHAT_ID
): MetaChatTask<ChapterMeta> {
  const external = buildChapterMetaExternalPrompt(book, chapter, ideasCount);
  return jsonTask(
    wrapExternalPrompt(
      external.agentId,
      external.agentName,
      external.systemPrompt,
      external.userPrompt,
      chatId
    ),
    raw => parseChapterMetaAnswer(raw, ideasCount)
  );
}

/**
 * Текст user-промпта для чата без обёртки: нужен тесту паритета «чат = API».
 * Переменные не подставляются — сравнение идёт с сырым текстом API-билдера.
 */
export function rawChapterMetaUserPrompt(book: Book, chapter: Chapter, ideasCount: number): string {
  return buildChapterMetaUserPrompt(book, chapter, ideasCount);
}

/** Подстановка переменных книги — тот же шов, что у внешнего этапа. */
export function withBookVariables(book: Book, prompt: string): string {
  return applyPromptVariables(prompt, resolvePromptVariables(book));
}
