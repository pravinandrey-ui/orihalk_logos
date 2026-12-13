/**
 * Дописывание уже начатой книги: мастер загрузил чужую рукопись (или автор
 * вернулся к своей), и продолжение должно жить **в той же книге**.
 *
 * Отдельный слой, как `wizardDraftActions`: `useBookStore.ts` не растёт, а правило
 * «книга пишется одним `saveBookToStorage`» остаётся в силе. Слой не вызывает
 * модель: он только добавляет главы и запоминает направление, которое затем
 * читают промпты планировщика и писателя.
 */
import type { StoreApi } from 'zustand';
import type { Book } from '../types/book';
import type { BookState } from './useBookStore';
import { addChapterToBook } from './bookStoryActions';
import { getBookById, getBookList, saveBookToStorage } from '../utils/storage';
import { invalidateContextCache } from '../utils/contextBuilder';

/** Больше десяти глав за один заход — это уже новый акт, а не «дописать». */
export const MAX_CONTINUATION_CHAPTERS = 10;

export interface BookContinuationActions {
  /**
   * Добавить главы в конец текущей книги и запомнить направление продолжения.
   *
   * Возвращает id первой новой главы (её и надо открыть) или `null`, если книги
   * нет, она пуста или добавить нечего. Уже написанные главы не меняются.
   */
  startBookContinuation: (options: {
    /**
     * Книга, которую дописываем. Без id — открытая. Id обязателен там, где
     * диалог мог открыться поверх другой книги: иначе главы уедут не туда.
     */
    bookId?: string;
    chapterCount: number;
    /** Свободное указание автора: куда вести продолжение. */
    direction?: string;
  }) => string | null;
  /** Убрать направление продолжения, не трогая главы. */
  clearContinuationDirection: () => void;
}

export function createBookContinuationActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): BookContinuationActions {
  return {
    startBookContinuation: ({ bookId, chapterCount, direction }) => {
      const state = get();
      const current = bookId
        ? state.currentBook?.id === bookId
          ? state.currentBook
          : getBookById(bookId)
        : state.currentBook;
      if (!current || current.chapters.length === 0) return null;

      const count = Math.max(
        1,
        Math.min(MAX_CONTINUATION_CHAPTERS, Math.floor(chapterCount) || 1)
      );
      const firstNewIndex = current.chapters.length;
      let updated: Book = current;
      for (let index = 0; index < count; index += 1) {
        updated = addChapterToBook(updated);
      }
      const firstNew = updated.chapters[firstNewIndex];
      if (!firstNew) return null;

      const trimmedDirection = direction?.trim();
      const generationConfig = updated.generationConfig ?? {
        steps: [],
        targetChapterCount: updated.chapters.length,
        pauseBetweenChapters: true,
      };
      updated = {
        ...updated,
        // Цель книги растёт вместе с добавленными главами: иначе «движение к
        // финалу» считало бы новые главы лишними.
        generationConfig: { ...generationConfig, targetChapterCount: updated.chapters.length },
        updatedAt: Date.now(),
      };
      // Пустое поле — это «убрать направление», а не «оставить прежнее»:
      // диалог всегда присылает строку и предзаполняет её текущим значением.
      if (trimmedDirection) updated.continuationDirection = trimmedDirection;
      else delete updated.continuationDirection;

      invalidateContextCache(current.id);
      const result = saveBookToStorage(updated);
      // Активную книгу меняем только если дописывали именно её. Иначе диалог
      // из «Проектов» увёл бы рабочую зону в другую книгу до решения автора.
      const isOpen = state.currentBook?.id === updated.id;
      set({
        ...(isOpen ? { currentBook: updated, activeChapterId: firstNew.id } : {}),
        bookList: getBookList(),
        lastQuotaError: result.isQuotaExceeded ? result.error || null : null,
      });
      return firstNew.id;
    },

    clearContinuationDirection: () => {
      const current = get().currentBook;
      if (!current?.continuationDirection) return;
      const updated: Book = { ...current, updatedAt: Date.now() };
      delete updated.continuationDirection;
      invalidateContextCache(current.id);
      saveBookToStorage(updated);
      set({ currentBook: updated, bookList: getBookList() });
    },
  };
}
