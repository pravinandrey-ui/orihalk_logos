/**
 * Аналитические агенты импорта сторонней книги.
 *
 * Их два, и они не этапы пайплайна:
 *  - «Аналитик импорта» читает пачку глав и возвращает саммари + дифф мира;
 *  - «Метаданные импорта» сводит саммари в название, жанр и синопсис.
 *
 * Промпты собираются здесь же, одной функцией, и API, внешний чат и оценка
 * стоимости берут их отсюда — иначе каналы разойдутся (эту ошибку уже ловили в
 * пайплайне этапов). Системный промпт проходит через
 * `resolveAgentSystemPrompt(agent, book)`: правки пользователя в «Детали →
 * Агенты» и плейсхолдеры объёма работают как у остальных агентов.
 *
 * Книга на шаге анализа — черновик (`buildDraftBook`): документа ещё нет, но
 * `getEffectiveAgentConfig` требует книгу, иначе теряется per-book override.
 */
import type { Book } from '../../types/book';
import type { ImportChapterSummary, ImportedBookMeta } from '../../types/bookImport';
import { getEffectiveAgentConfig, resolveAgentSystemPrompt } from './config';
import { callWithFallback } from './call';
import type { TokenHandler } from './context';
import { agentCallRoute } from '../../utils/stageModelRouting';
import {
  buildImportAnalystUserPrompt,
  buildImportMetaUserPrompt,
  type EntityDigest,
  type ImportBatchChapter,
} from '../../utils/bookImport/prompts';
import {
  parseImportAnalystResponse,
  parseImportMetaResponse,
  type ParsedAnalystResponse,
} from '../../utils/bookImport/parse';

/** Готовый запрос к модели: то, что уходит в API и копируется во внешний чат. */
export interface ImportAgentRequest {
  agentId: string;
  agentName: string;
  systemPrompt: string;
  userPrompt: string;
  temperature: number;
  maxTokens?: number;
}

interface ImportAnalystRequestInput {
  draft: Book;
  title: string;
  genre: string;
  chapters: ImportBatchChapter[];
  known?: { characters?: string[]; locations?: string[]; items?: string[]; plotLines?: string[] };
}

/** Запрос «Аналитика импорта» для одной пачки глав. */
export function buildImportAnalystRequest(input: ImportAnalystRequestInput): ImportAgentRequest {
  const agent = getEffectiveAgentConfig('importAnalyst', input.draft);
  return {
    agentId: 'importAnalyst',
    agentName: agent.name,
    systemPrompt: resolveAgentSystemPrompt(agent, input.draft),
    userPrompt: buildImportAnalystUserPrompt({
      title: input.title,
      genre: input.genre,
      chapters: input.chapters,
      known: input.known,
    }),
    temperature: agent.temperature,
    maxTokens: agent.maxTokens,
  };
}

interface ImportMetaRequestInput {
  draft: Book;
  titleGuess: string;
  summaries: ImportChapterSummary[];
  digest: EntityDigest;
}

/** Запрос агента метаданных (сводящий: саммари + дайджест Библии). */
export function buildImportMetaRequest(input: ImportMetaRequestInput): ImportAgentRequest {
  const agent = getEffectiveAgentConfig('importMetaAnalyst', input.draft);
  return {
    agentId: 'importMetaAnalyst',
    agentName: agent.name,
    systemPrompt: resolveAgentSystemPrompt(agent, input.draft),
    userPrompt: buildImportMetaUserPrompt({
      titleGuess: input.titleGuess,
      summaries: input.summaries,
      digest: input.digest,
    }),
    temperature: agent.temperature,
    maxTokens: agent.maxTokens,
  };
}

/** Отправляет запрос анализа пачки и разбирает ответ. */
export async function runImportAnalyst(
  input: ImportAnalystRequestInput,
  onToken?: TokenHandler
): Promise<ParsedAnalystResponse> {
  const request = buildImportAnalystRequest(input);
  const raw = await callWithFallback(
    request.systemPrompt,
    request.userPrompt,
    request.temperature,
    true,
    request.agentName,
    onToken,
    request.maxTokens,
    agentCallRoute(request.agentId, input.draft),
    input.draft.id
  );
  return parseImportAnalystResponse(
    raw,
    input.chapters.map(chapter => chapter.number)
  );
}

/** Отправляет запрос метаданных и нормализует ответ. */
export async function runImportBookMeta(
  input: ImportMetaRequestInput,
  fallback: ImportedBookMeta,
  onToken?: TokenHandler
): Promise<ImportedBookMeta> {
  const request = buildImportMetaRequest(input);
  const raw = await callWithFallback(
    request.systemPrompt,
    request.userPrompt,
    request.temperature,
    true,
    request.agentName,
    onToken,
    request.maxTokens,
    agentCallRoute(request.agentId, input.draft),
    input.draft.id
  );
  return parseImportMetaResponse(raw, fallback);
}

/** Разбор ответа, вставленного из внешнего чата (тот же разбор, что у API). */
export { parseImportAnalystResponse, parseImportMetaResponse };
