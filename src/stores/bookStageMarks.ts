/**
 * Слой отметок этапов: «этот агент отработал по этой главе».
 *
 * Анализ и ревизия не меняют текст главы, поэтому их провенанс — отдельное
 * поле документа (`Chapter.stageMarks`: полки `analysis` и `revision`,
 * `agentId` → время прогона). Живёт в фабрике, как слой сущностей
 * (`bookEntityActions`), чтобы файл стора не рос: запись по-прежнему одна —
 * фабрика получает `set`/`get` того же стора.
 *
 * Почему не в памяти рабочей зоны: «выполнено» — факт произведения. В памяти
 * сессии отметки терялись при перезагрузке, и автор повторял уже сделанные
 * этапы; в книге они читаются статусом шага (`utils/stageStatus`) и уезжают в
 * бэкап вместе с книгой.
 */
import type { StoreApi } from 'zustand';
import type { Book } from '../types/book';
import type { StageRunKind } from '../utils/stageStatus';
import type { BookState } from './useBookStore';
import { saveBookToStorage } from '../utils/storage';

export interface StageMarkActions {
  /**
   * Отметить этап анализа или ревизии как выполненный по этой главе.
   * Повторный прогон обновляет время — отметка остаётся «выполнено», а не
   * копится списком.
   */
  markStageDone: (chapterId: string, kind: StageRunKind, agentId: string) => void;
}

export function createStageMarkActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): StageMarkActions {
  return {
    markStageDone: (chapterId, kind, agentId) => {
      const current = get().currentBook;
      if (!current) return;
      const target = current.chapters.find(ch => ch.id === chapterId);
      if (!target) return;

      const marks = target.stageMarks ?? {};
      const chapters = current.chapters.map(ch =>
        ch.id === chapterId
          ? {
              ...ch,
              stageMarks: {
                ...marks,
                [kind]: { ...(marks[kind] ?? {}), [agentId]: Date.now() },
              },
            }
          : ch
      );
      const updated: Book = { ...current, chapters, updatedAt: Date.now() };
      saveBookToStorage(updated);
      set({ currentBook: updated });
    },
  };
}
