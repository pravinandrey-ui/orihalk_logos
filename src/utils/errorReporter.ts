import { AppError, isAbortError, toAppError, type ErrorCode } from './appError';
import { toUserMessage } from './appError';
import { redactSecrets, redactText } from './redact';
import { STORAGE_KEYS } from './storageKeys';
import { showError } from './toast';

/**
 * Единственный сток ошибок приложения.
 *
 * Задачи:
 *  1. **Ничего не терять.** Отклонённые промисы и ошибки вне React раньше
 *     исчезали в консоли — теперь они попадают в журнал (`getErrorLog`) и
 *     показываются пользователю.
 *  2. **Не спамить.** Одинаковые сообщения схлопываются: тост — не чаще раза в
 *     5 секунд, запись в журнал — не чаще раза в секунду на пару `scope+message`.
 *  3. **Дать опору для UI.** Журнал читает панель «Журнал ошибок» (раздел
 *     «Настройки»), а диагностика (`api/diagnose.ts`) может забрать его целиком.
 *
 * Журнал — кольцевой буфер на 50 записей в `sessionStorage`: переживает
 * перезагрузку, не занимает квоту основного хранилища и не уезжает в бэкап.
 *
 * Конфиденциальность: все три выхода — консоль, журнал и тост — проходят
 * через `utils/redact`. Сырой `cause` в консоль не уходит: именно он чаще
 * всего несёт заголовок `Authorization` или адрес с ключом в параметре.
 */

export interface ErrorLogEntry {
  id: string;
  /** Момент возникновения (ms). */
  at: number;
  code: ErrorCode;
  message: string;
  /** Где произошло: `react.boundary`, `window.unhandledrejection`, `projects.select-book`… */
  scope: string;
  /** Первые строки стека — для разбора, не для показа. */
  stack?: string;
}

const MAX_ENTRIES = 50;
const TOAST_THROTTLE_MS = 5_000;
const LOG_DEDUPE_MS = 1_000;

let entries: ErrorLogEntry[] = loadEntries();
let lastToast: { message: string; at: number } | null = null;
const listeners = new Set<(entries: ErrorLogEntry[]) => void>();

function sessionStore(): Storage | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

function loadEntries(): ErrorLogEntry[] {
  const store = sessionStore();
  if (!store) return [];
  try {
    const raw = store.getItem(STORAGE_KEYS.errorLog);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Записи старых сборок могли сохранить ключ до появления редакции —
    // чистим и при чтении, а не только при записи.
    return parsed
      .filter(isLogEntry)
      .slice(-MAX_ENTRIES)
      .map(entry => ({
        ...entry,
        message: redactText(entry.message),
        ...(entry.stack ? { stack: redactText(entry.stack) } : {}),
      }));
  } catch {
    return [];
  }
}

function isLogEntry(value: unknown): value is ErrorLogEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<ErrorLogEntry>;
  return (
    typeof entry.message === 'string' &&
    typeof entry.scope === 'string' &&
    typeof entry.at === 'number' &&
    Number.isFinite(entry.at)
  );
}

function persist(): void {
  const store = sessionStore();
  if (!store) return;
  try {
    store.setItem(STORAGE_KEYS.errorLog, JSON.stringify(entries));
  } catch {
    /* переполнение sessionStorage — журнал не критичен */
  }
}

function notify(): void {
  for (const listener of [...listeners]) listener(entries);
}

function stackOf(error: unknown): string | undefined {
  if (error instanceof Error && error.stack) {
    return redactText(error.stack.split('\n').slice(0, 6).join('\n'));
  }
  return undefined;
}

interface ReportOptions {
  /** Не показывать тост (ошибку уже показали инлайном или это фон). */
  silent?: boolean;
  /** Не писать в журнал (например, ожидаемая деградация с готовым фолбэком). */
  quiet?: boolean;
}

/**
 * Записывает ошибку в журнал и (если не `silent`) показывает тост.
 * Возвращает нормализованный `AppError` — вызывающий код может использовать
 * `code`, чтобы предложить конкретное действие.
 */
export function reportError(
  error: unknown,
  scope: string,
  options: ReportOptions = {}
): AppError {
  const appError = toAppError(error);
  if (appError.code === 'aborted' || isAbortError(error)) return appError;

  // Один безопасный текст на все выходы: журнал, консоль, тост, дедупликация.
  const safeMessage = redactText(appError.userMessage);
  const safeScope = redactText(scope);

  if (!options.quiet) {
    const now = Date.now();
    const previous = entries[entries.length - 1];
    const isDuplicate =
      previous &&
      previous.scope === safeScope &&
      previous.message === safeMessage &&
      now - previous.at < LOG_DEDUPE_MS;

    if (!isDuplicate) {
      entries = [
        ...entries.slice(-(MAX_ENTRIES - 1)),
        {
          id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
          at: now,
          code: appError.code,
          message: safeMessage,
          scope: safeScope,
          stack: stackOf(error),
        },
      ];
      persist();
      notify();
    }
  }

  // Консоль — всегда: так ошибку видят и dev-инструменты, и e2e-стражи.
  // Причина проходит редакцию целиком: в ней могут быть headers и URL с ключом.
  console.error(
    `[${safeScope}] ${appError.code}: ${safeMessage}`,
    redactSecrets(appError.cause ?? error)
  );

  if (!options.silent) {
    const message = redactText(toUserMessage(error));
    const now = Date.now();
    if (!lastToast || lastToast.message !== message || now - lastToast.at > TOAST_THROTTLE_MS) {
      lastToast = { message, at: now };
      try {
        showError(message);
      } catch {
        // Окружение без DOM (unit-тесты, SSR): журнал уже записан, тост не нужен.
      }
    }
  }

  return appError;
}

/** Текущий журнал (новые записи — в конце). */
export function getErrorLog(): ErrorLogEntry[] {
  return entries;
}

/** Подписка на журнал: панель «Журнал ошибок» обновляется без перезагрузки. */
export function subscribeErrorLog(listener: (entries: ErrorLogEntry[]) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearErrorLog(): void {
  entries = [];
  persist();
  notify();
}

/** Полный сброс состояния репортёра (тесты, смена пользователя). */
export function resetErrorReporter(): void {
  entries = [];
  lastToast = null;
  persist();
  notify();
}

/**
 * Глобальные перехватчики: ошибки в промисах и в обработчиках вне React.
 * Возвращает функцию отписки (используется в тестах).
 */
export function installGlobalErrorHandlers(): () => void {
  if (typeof window === 'undefined' || !window.addEventListener) return () => {};

  const onError = (event: ErrorEvent) => {
    // Ресурсные ошибки (`Failed to load resource`) не содержат `error` и не
    // относятся к логике приложения — их не шумим в журнал.
    if (!event.error && !event.message) return;
    reportError(event.error ?? event.message, 'window.error');
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    reportError(event.reason, 'window.unhandledrejection');
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
