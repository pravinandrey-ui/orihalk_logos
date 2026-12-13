/**
 * Ленивый журнал версий главы.
 *
 * Снимки — самая тяжёлая часть книги, поэтому в документ открытой книги едет
 * только «хвост» цепочки (самый старый срез, он же baseline). Полный журнал
 * поднимает диалог истории: `loadChapterHistory` читает записи
 * (`storage/snapshotStore.ts`) и **дописывает цепочку в главу**, а не в
 * отдельную карту сессии — иначе после правки текста в диалоге остался бы
 * устаревший список, а «сколько версий» отвечали бы два разных источника.
 *
 * Книга при этом не сохраняется: чтение журнала не меняет данные.
 */
import type { StoreApi } from 'zustand';
import type { VersionSnapshot } from '../types/book';
import type { BookState } from './useBookStore';
import { readChapterSnapshots } from '../utils/storage/snapshotStore';

export interface ChapterHistoryActions {
  /** Идёт чтение журнала версий главы (скелетон в диалоге истории). */
  historyLoading: Record<string, boolean>;
  /** Поднять полную цепочку срезов главы из записей. */
  loadChapterHistory: (chapterId: string) => Promise<void>;
}

export function createChapterHistoryActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): ChapterHistoryActions {
  return {
    historyLoading: {},

    loadChapterHistory: async chapterId => {
      const book = get().currentBook;
      if (!book || get().historyLoading[chapterId]) return;
      const have =
        book.chapters.find(chapter => chapter.id === chapterId)?.contentHistory.length ?? 0;

      set(state => ({ historyLoading: { ...state.historyLoading, [chapterId]: true } }));

      let chain: VersionSnapshot[] = [];
      try {
        chain = await readChapterSnapshots(book.id, chapterId);
      } catch {
        chain = [];
      }

      set(state => {
        const current = state.currentBook;
        const historyLoading = { ...state.historyLoading, [chapterId]: false };
        // Книга сменилась или журнала не нашлось — «хвост» в книге не трогаем.
        if (!current || current.id !== book.id || chain.length <= have) {
          return { historyLoading };
        }
        const chapters = current.chapters.map(chapter =>
          chapter.id === chapterId
            ? { ...chapter, contentHistory: chain, historyCount: chain.length }
            : chapter
        );
        return { historyLoading, currentBook: { ...current, chapters } };
      });
    },
  };
}
