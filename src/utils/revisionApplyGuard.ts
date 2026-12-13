/**
 * Можно ли применить готовую ревизию к открытой книге.
 *
 * Диалог сравнения — сессионный: пока он висит, автор мог переключить книгу,
 * удалить главу или дописать текст. Запись «по снимку» в этом случае теряет
 * правку, поэтому решение о применении проверяет три факта, а не доверяет
 * состоянию диалога.
 */
import type { Book } from '../types/book';

export type RevisionApplyBlock = 'book' | 'chapter' | 'text';

export interface RevisionApplyTarget {
  bookId: string;
  chapterId: string;
  originalText: string;
}

export function checkRevisionApplyTarget(
  target: RevisionApplyTarget,
  book: Book | null | undefined
): RevisionApplyBlock | null {
  if (!book || book.id !== target.bookId) return 'book';
  const chapter = book.chapters.find(item => item.id === target.chapterId);
  if (!chapter) return 'chapter';
  if ((chapter.content ?? '') !== target.originalText) return 'text';
  return null;
}
