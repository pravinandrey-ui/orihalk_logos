import type { LLMProvider } from '../types/api';
import type { SpendDelta } from '../utils/bookSpend';

/**
 * Журнал вызовов: лимиты хранения, обрезка тел запроса/ответа и сборщики
 * записей. Вынесено из стора, чтобы стор описывал состояние и действия, а
 * правила хранения жили отдельно и были закреплены тестами.
 *
 * Записи — это чужой JSON прошлых сборок после импорта, поэтому поля
 * опциональны; сборщики всегда создают полную запись нового формата.
 */

/** Фазы обращения к провайдеру — от подготовки до разбора ответа. */
export type ApiPhase =
  | 'prepare'
  | 'request'
  | 'awaiting'
  | 'receiving'
  | 'parsing'
  | 'done'
  | 'error'
  | 'aborted';

export interface ApiCallPhaseEntry {
  phase: ApiPhase;
  at: number;
}

/** Полное описание отправленного запроса — для раскрываемой карточки в журнале. */
export interface ApiCallRequestInfo {
  provider: LLMProvider | string;
  model: string;
  systemPrompt?: string;
  userPrompt?: string;
  messages?: { role: string; content: string }[];
  jsonMode: boolean;
  temperature?: number;
  /** undefined = «без лимита» (max_tokens не отправляется). */
  maxTokens?: number;
  stream: boolean;
}

export interface ApiCallRecord {
  id: string;
  timestamp: number;
  agentName: string;
  provider: LLMProvider | string;
  model: string;
  durationMs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** Токены, попавшие в кэш провайдера (префикс/переиспользованная история). */
  cachedPromptTokens?: number;
  status: 'success' | 'error' | 'aborted';
  errorMessage?: string;
  /** Источник записи: обычный вызов провайдера или ручной этап во внешнем чате. */
  source: 'api' | 'external';
  /**
   * Книга, к которой относится вызов. Метки нет у записей до появления фичи —
   * они попадают только в общий итог приложения, а не в расход книги.
   */
  bookId?: string;
  /** Номер главы (для внешних вызовов — группировка экономии по главам). */
  chapterNumber?: number;
  /** Токены, сэкономленные внешним этапом (не списаны с нашего API). */
  savedTokens?: number;
  /** Тело запроса (может быть обрезано — см. responseTruncated). */
  request?: ApiCallRequestInfo;
  /** Сырой текст ответа (может быть обрезан лимитом хранения). */
  responseText?: string;
  /** true, если тело запроса или ответа обрезано при сохранении. */
  responseTruncated?: boolean;
  /** История переходов по фазам с таймстампами. */
  phases?: ApiCallPhaseEntry[];
}

/** Сколько последних вызовов храним между перезапусками. */
export const API_HISTORY_LIMIT = 30;
/** Потолок тела запроса (промпты большие, но localStorage не резиновый). */
export const MAX_RECORD_REQUEST_CHARS = 16000;
/** Потолок тела ответа. */
export const MAX_RECORD_RESPONSE_CHARS = 24000;
/** Общий размерный guard журнала: при превышении отбрасываем старейшие записи. */
const JOURNAL_MAX_CHARS = 900_000;


/** Обрезает текст до лимита хранения, сообщая, была ли обрезка. */
function truncateText(value: string | undefined, max: number): { text?: string; truncated: boolean } {
  if (typeof value !== 'string' || value.length <= max) return { text: value, truncated: false };
  return { text: value.slice(0, max), truncated: true };
}

/** Ограничивает размер тела запроса (промпты и массив messages) перед сохранением. */
function limitRequestInfo(info: ApiCallRequestInfo | undefined): {
  request?: ApiCallRequestInfo;
  truncated: boolean;
} {
  if (!info) return { request: undefined, truncated: false };

  let truncated = false;
  const system = truncateText(info.systemPrompt, MAX_RECORD_REQUEST_CHARS);
  const user = truncateText(info.userPrompt, MAX_RECORD_REQUEST_CHARS);
  truncated = truncated || system.truncated || user.truncated;

  let messages: { role: string; content: string }[] | undefined;
  if (info.messages && info.messages.length > 0) {
    messages = [];
    let used = 0;
    for (const message of info.messages) {
      const remaining = MAX_RECORD_REQUEST_CHARS - used;
      if (remaining <= 0) {
        truncated = true;
        messages.push({ role: message.role, content: '…(обрезано)' });
        continue;
      }
      if (message.content.length > remaining) {
        truncated = true;
        messages.push({ role: message.role, content: message.content.slice(0, remaining) });
        used += remaining;
      } else {
        messages.push({ role: message.role, content: message.content });
        used += message.content.length;
      }
    }
  }

  return {
    request: { ...info, systemPrompt: system.text, userPrompt: user.text, messages },
    truncated,
  };
}

/** Держит журнал в пределах лимита записей и общего размера. */
export function capHistory(records: ApiCallRecord[]): ApiCallRecord[] {
  let result = records.slice(0, API_HISTORY_LIMIT);
  while (result.length > 1 && JSON.stringify(result).length > JOURNAL_MAX_CHARS) {
    result = result.slice(0, result.length - 1);
  }
  return result;
}

/** Добавляет фазу, не дублируя подряд идущие одинаковые переходы. */
export function appendPhase(phases: ApiCallPhaseEntry[], phase: ApiPhase): ApiCallPhaseEntry[] {
  const last = phases[phases.length - 1];
  if (last?.phase === phase) return phases;
  return [...phases, { phase, at: Date.now() }];
}

/**
 * Минимум, который нужен сборщику записи от активного запроса. Совпадает по
 * форме с `ActiveRequestInfo`, но не тянет из стора `AbortController`.
 */
interface RecordSource {
  id: string;
  agentName: string;
  bookId?: string;
  provider: LLMProvider | string;
  model: string;
  startedAt: number;
  request?: ApiCallRequestInfo;
  phases: ApiCallPhaseEntry[];
}

export interface TokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  cachedPromptTokens?: number;
}

/** Запись журнала вместе с приращением агрегата книги — одним объектом. */
interface BuiltRecord {
  record: ApiCallRecord;
  spend: SpendDelta;
}

function durationOf(source: RecordSource, now: number): number {
  return Math.max(1, now - source.startedAt);
}

/** Успешный вызов API: токены, экономия кэша и приращение агрегата книги. */
export function buildSuccessRecord(
  source: RecordSource,
  tokens: TokenUsage | undefined,
  responseText: string | undefined
): BuiltRecord {
  const now = Date.now();
  const promptTokens = tokens?.promptTokens ?? 0;
  const completionTokens = tokens?.completionTokens ?? 0;
  const totalTokens = tokens?.totalTokens ?? promptTokens + completionTokens;
  const cachedPromptTokens = tokens?.cachedPromptTokens ?? 0;

  const { request, truncated: requestTruncated } = limitRequestInfo(source.request);
  const response = truncateText(responseText, MAX_RECORD_RESPONSE_CHARS);

  return {
    record: {
      id: source.id,
      timestamp: now,
      agentName: source.agentName,
      bookId: source.bookId,
      provider: source.provider,
      model: source.model,
      durationMs: durationOf(source, now),
      promptTokens,
      completionTokens,
      totalTokens,
      cachedPromptTokens: cachedPromptTokens || undefined,
      status: 'success',
      source: 'api',
      request,
      responseText: response.text,
      responseTruncated: requestTruncated || response.truncated || undefined,
      phases: source.phases,
    },
    spend: {
      requests: 1,
      promptTokens,
      completionTokens,
      totalTokens,
      cachedPromptTokens,
      // Экономия — токены, попавшие в кэш провайдера: с нашего счёта они не
      // списываются, поэтому это факт в токенах, а не оценка в валюте.
      savedTokens: cachedPromptTokens,
      at: now,
    },
  };
}

/** Сбой или отмена вызова: токенов нет, в агрегате книги растёт только счётчик. */
export function buildFailureRecord(
  source: RecordSource,
  errorMessage: string,
  isAborted: boolean,
  responseText: string | undefined
): BuiltRecord {
  const now = Date.now();
  const { request, truncated: requestTruncated } = limitRequestInfo(source.request);
  const response = truncateText(responseText, MAX_RECORD_RESPONSE_CHARS);

  return {
    record: {
      id: source.id,
      timestamp: now,
      agentName: source.agentName,
      bookId: source.bookId,
      provider: source.provider,
      model: source.model,
      durationMs: durationOf(source, now),
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      status: isAborted ? 'aborted' : 'error',
      source: 'api',
      errorMessage,
      request,
      responseText: response.text,
      responseTruncated: requestTruncated || response.truncated || undefined,
      phases: appendPhase(source.phases, isAborted ? 'aborted' : 'error'),
    },
    spend: { requests: 1, failedRequests: 1, at: now },
  };
}

/** Параметры внешнего этапа: активного запроса нет, с нашего API не списано ничего. */
interface ExternalCallInput {
  agentName: string;
  provider: LLMProvider | string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  durationMs: number;
  chapterNumber?: number;
  bookId?: string;
}

/** Этап, выполненный во внешнем чате: экономия токенов. */
export function buildExternalRecord(input: ExternalCallInput): BuiltRecord {
  const now = Date.now();
  const promptTokens = Math.max(0, Math.round(input.promptTokens || 0));
  const completionTokens = Math.max(0, Math.round(input.completionTokens || 0));
  const totalTokens = promptTokens + completionTokens;

  return {
    record: {
      id: `ext_${now}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: now,
      agentName: input.agentName,
      bookId: input.bookId,
      provider: input.provider,
      model: input.model,
      durationMs: Math.max(1, Math.round(input.durationMs || 0)),
      promptTokens,
      completionTokens,
      totalTokens,
      status: 'success',
      source: 'external',
      chapterNumber: input.chapterNumber,
      savedTokens: totalTokens,
    },
    spend: {
      externalRequests: 1,
      savedTokens: totalTokens,
      at: now,
    },
  };
}
