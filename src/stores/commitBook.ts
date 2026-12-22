import type { StoreApi } from 'zustand';
import type { Book } from '../types/book';
import type { BookState } from './useBookStore';
import { getBookList, saveBookToStorage } from '../utils/storage';
import { invalidateContextCache } from '../utils/contextBuilder';

export interface CommitBookOptions {
  /** Не обновлять currentBook даже при успехе (адресная запись закрытой книги). */
  keepCurrent?: boolean;
  /** Не обновлять список книг, если метаданные не менялись. */
  skipBookList?: boolean;
  /** При ошибке вернуть книгу в прежнее состояние (не оптимистично). */
  rollbackOnError?: boolean;
  /** Дополнительные поля стора, применяемые вместе с книгой. */
  extra?: Partial<BookState>;
  /** Поля, которые применяются только если обновляется текущая книга. */
  currentExtra?: Partial<BookState>;
  /** Сделать эту книгу текущей, даже если открыта другая (завершение мастера). */
  forceCurrent?: boolean;
  /** Сбросить кэш контекста (по умолчанию да для открытой книги). */
  invalidate?: boolean;
}

export interface CommitBookResult {
  success: boolean;
  error?: string;
  isQuotaExceeded?: boolean;
}

/**
 * Единый путь записи книги из действий стора: сохраняет документ, обновляет
 * стор только согласованно и всегда доводит ошибку сохранения до баннера.
 */
export function commitBook(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState'],
  updated: Book,
  options: CommitBookOptions = {}
): CommitBookResult {
  const res = saveBookToStorage(updated);
  const state = get();
  const isCurrent = state.currentBook?.id === updated.id;
  const updateCurrent =
    !options.keepCurrent &&
    (isCurrent || options.forceCurrent === true) &&
    (res.success || !options.rollbackOnError);
  if (res.success && isCurrent && options.invalidate !== false) {
    invalidateContextCache(updated.id);
  }
  const errorPatch = res.success
    ? { lastQuotaError: null }
    : res.isQuotaExceeded
      ? { lastQuotaError: res.error || 'Хранилище браузера заполнено' }
      : { lastStorageError: res.error || 'Не удалось сохранить книгу' };
  set({
    ...(updateCurrent ? { currentBook: updated } : {}),
    ...(options.skipBookList ? {} : { bookList: getBookList() }),
    ...errorPatch,
    ...(options.extra && (res.success || !options.rollbackOnError) ? options.extra : {}),
    ...(updateCurrent && options.currentExtra ? options.currentExtra : {}),
  });
  return {
    success: res.success,
    error: res.error,
    isQuotaExceeded: res.isQuotaExceeded,
  };
}
