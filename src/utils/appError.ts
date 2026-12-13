import { ERROR_MESSAGES, type ErrorCode } from '../data/errorMessages';
import { getErrorMessage } from './errors';

export type { ErrorCode };

/**
 * Единый тип прикладной ошибки.
 *
 * Зачем: до него UI различал «нет ключа», «лимит», «сеть» и «битый JSON» по
 * тексту сообщения (`(e as Error).message` в шести местах, `e?.message`, `String(e)`).
 * Теперь любая ошибка проходит через `toAppError` и получает `code` + готовый
 * `userMessage`, а слой показа (тост / инлайн / граница) решает, что делать.
 *
 * Границы ответственности:
 *  - `code` — только для UI-решений (показать «открыть настройки», предложить
 *    внешний чат, повторить запрос);
 *  - `userMessage` — готовый текст на русском;
 *  - `cause` — исходная ошибка (для журнала, не для показа).
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly userMessage: string;
  readonly context?: Record<string, unknown>;
  /** Исходная ошибка. `Error.cause` объявлен не во всех целях сборки — держим своё поле. */
  declare readonly cause?: unknown;

  constructor(message: string, options: AppErrorOptions = {}) {
    super(message);
    this.name = 'AppError';
    this.code = options.code ?? 'unknown';
    this.userMessage = options.userMessage || ERROR_MESSAGES[this.code];
    this.context = options.context;
    if (options.cause !== undefined) {
      (this as { cause?: unknown }).cause = options.cause;
    }
  }
}

interface AppErrorOptions {
  code?: ErrorCode;
  userMessage?: string;
  context?: Record<string, unknown>;
  cause?: unknown;
}

interface ErrorLike {
  name?: string;
  message?: string;
  status?: number;
  code?: string;
}

/** Отмена (abort) — не ошибка: её нельзя показывать и логировать. */
export function isAbortError(error: unknown): boolean {
  const e = error as ErrorLike | null | undefined;
  return e?.name === 'AbortError' || e?.name === 'TimeoutError' || e?.code === 'ABORT_ERR';
}

/**
 * Классификация неизвестной ошибки в код.
 *
 * Это единственное место, где «сырой» сигнал (HTTP-статус, имя исключения,
 * текст) превращается в код. Доменные предикаты остаются при своих доменах:
 * `llmClient.isQuotaError` (решение о внешнем чате) делегирует сюда же, а
 * `storage.describeStorageError` отвечает за переполнение квоты браузера.
 */
export function classifyError(error: unknown): ErrorCode {
  if (error instanceof AppError) return error.code;
  if (isAbortError(error)) return 'aborted';

  const e = error as ErrorLike | null | undefined;
  const name = e?.name ?? '';
  // Переполнение квоты браузера (IndexedDB/localStorage) — не «лимит провайдера».
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') return 'storage';
  if (name === 'ZodError') return 'validation';
  if (error instanceof SyntaxError) return 'parse';

  if (typeof e?.status === 'number') {
    if (e.status === 401 || e.status === 403) return 'auth';
    if (e.status === 429 || e.status === 402) return 'quota';
    if (e.status >= 500) return 'network';
  }
  if (e?.code === 'insufficient_quota') return 'quota';

  const message =
    typeof e?.message === 'string' && e.message
      ? e.message
      : typeof error === 'string'
        ? error
        : '';

  if (/insufficient_quota|quota|rate limit|лимит|429|402/i.test(message)) return 'quota';
  if (/failed to fetch|networkerror|network request failed|load failed|err_network/i.test(message)) {
    return 'network';
  }
  if (/unexpected token|invalid json|не удалось разобрать json/i.test(message)) return 'parse';
  return 'unknown';
}

/** Приводит любую ошибку к `AppError` (идемпотентно). */
export function toAppError(
  error: unknown,
  fallback = '',
  context?: Record<string, unknown>
): AppError {
  if (error instanceof AppError && !context) return error;
  const code = classifyError(error);
  const message = getErrorMessage(error) || fallback || ERROR_MESSAGES[code];
  return new AppError(message, {
    code,
    userMessage: message,
    cause: error,
    context: context ?? (error instanceof AppError ? error.context : undefined),
  });
}

/**
 * Сообщение для пользователя. Заменяет собой `(e as Error).message` и
 * `String(e)` в компонентах: тип ошибки больше не влияет на то, увидит ли
 * пользователь текст или пустую строку.
 */
export function toUserMessage(error: unknown, fallback = ''): string {
  if (error instanceof AppError) return error.userMessage || fallback;
  const message = getErrorMessage(error);
  if (message) return message;
  return fallback || ERROR_MESSAGES[classifyError(error)];
}
