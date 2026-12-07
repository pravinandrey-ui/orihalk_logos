/**
 * Провенанс оценок главы: оценка судьи и итог ревизии.
 *
 * Оба действия пишут в документ произведения (`Chapter.analysis`,
 * `Chapter.previousAnalysis`, `Chapter.run.revision`), а не в память сессии:
 * «до/после» и тренд качества читаются разделом «Аналитика» после перезагрузки.
 *
 * Вынесено из `useBookStore` по бюджету файла — правило записи остаётся одно
 * (фабрика получает `set`/`get` того же стора), а стор не растёт.
 */
import type { StoreApi } from 'zustand';
import type { Book } from '../types/book';
import type { ChapterAnalysis, ChapterRevisionOutcome, ChapterRunInfo } from '../types/analysis';
import type { BookState } from './useBookStore';
import { saveBookToStorage } from '../utils/storage';

export interface ProvenanceActions {
  /** Сохранить оценку главы судьёй; прежняя уходит в `previousAnalysis`. */
  setChapterAnalysis: (chapterId: string, analysis: ChapterAnalysis) => void;
  /** Записать итог ревизии в провенанс прогона (оценки «до/после» и вердикт). */
  setRevisionOutcome: (chapterId: string, outcome: ChapterRevisionOutcome) => void;
}

export function createProvenanceActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): ProvenanceActions {
  return {
    setChapterAnalysis: (chapterId, analysis) => {
      const current = get().currentBook;
      if (!current) return;
      const chapters = current.chapters.map(ch =>
        ch.id === chapterId
          ? { ...ch, analysis, previousAnalysis: ch.analysis ?? ch.previousAnalysis }
          : ch
      );
      const updated: Book = { ...current, chapters, updatedAt: Date.now() };
      saveBookToStorage(updated);
      set({ currentBook: updated });
    },

    setRevisionOutcome: (chapterId, outcome) => {
      const current = get().currentBook;
      if (!current) return;
      const chapters = current.chapters.map(ch => {
        if (ch.id !== chapterId) return ch;
        const run: ChapterRunInfo = ch.run ?? { stages: [] };
        return { ...ch, run: { ...run, revision: outcome } };
      });
      const updated: Book = { ...current, chapters, updatedAt: Date.now() };
      saveBookToStorage(updated);
      set({ currentBook: updated });
    },
  };
}
