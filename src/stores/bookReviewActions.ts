/**
 * Срез стора «замечания, контекст сущностей и разбор анализа»: боковые
 * комментарии, ручные переопределения контекста, применение сущностей из
 * рецензии и сохранение паспорта анализа главы. Вынесено из `useBookStore`,
 * запись идёт единым путём `commitBook`.
 */
import type { StoreApi } from 'zustand';
import type { Book, Chapter } from '../types/book';
import type { BookState } from './useBookStore';
import { commitBook } from './commitBook';
import { appendCharacterHistory, buildCharacterHistoryEntries } from '../utils/characterHistory';
import { invalidateContextCache } from '../utils/contextBuilder';
import { commentsFromCritique } from '../utils/reviewCommentsFromCritique';
import { tryParseCritique } from '../utils/revisionBrief';
import { mergeChapterAnalysisPayload } from '../utils/chapterAnalysisPayload';

type ReviewActionKey =
  | 'addReviewComment'
  | 'setReviewCommentStatus'
  | 'removeReviewComment'
  | 'updateReviewCommentText'
  | 'setEntityContextMode'
  | 'applyReviewEntities'
  | 'setChapterAnalysisPayload';

type ReviewActions = Pick<BookState, ReviewActionKey>;

export function createReviewActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): ReviewActions {
  return {
  addReviewComment: (chapterId, comment) => {
    const current = get().currentBook;
    if (!current) return;
    const chapters = current.chapters.map(ch =>
      ch.id === chapterId
        ? { ...ch, reviewComments: [...(ch.reviewComments ?? []), comment] }
        : ch
    );
    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    commitBook(set, get, updated);
  },

  setReviewCommentStatus: (chapterId, commentId, status) => {
    const current = get().currentBook;
    if (!current) return;
    const chapters = current.chapters.map(ch =>
      ch.id === chapterId && ch.reviewComments?.length
        ? {
            ...ch,
            reviewComments: ch.reviewComments.map(comment =>
              comment.id === commentId ? { ...comment, status } : comment
            ),
          }
        : ch
    );
    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    commitBook(set, get, updated);
  },

  removeReviewComment: (chapterId, commentId) => {
    const current = get().currentBook;
    if (!current) return;
    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId || !ch.reviewComments?.length) return ch;
      const reviewComments = ch.reviewComments.filter(comment => comment.id !== commentId);
      if (reviewComments.length > 0) return { ...ch, reviewComments };
      const { reviewComments: _drop, ...rest } = ch;
      return rest as Chapter;
    });
    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    commitBook(set, get, updated);
  },

  updateReviewCommentText: (chapterId, commentId, text) => {
    const current = get().currentBook;
    if (!current) return;
    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId || !ch.reviewComments?.length) return ch;
      return {
        ...ch,
        reviewComments: ch.reviewComments.map(comment =>
          comment.id === commentId ? { ...comment, text } : comment
        ),
      };
    });
    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    commitBook(set, get, updated);
  },

  setEntityContextMode: (entityId, mode) => {
    const current = get().currentBook;
    if (!current) return;
    const pinned = new Set(current.contextOverrides?.pinned ?? []);
    const excluded = new Set(current.contextOverrides?.excluded ?? []);
    pinned.delete(entityId);
    excluded.delete(entityId);
    if (mode === 'pinned') pinned.add(entityId);
    if (mode === 'excluded') excluded.add(entityId);
    const overrides =
      pinned.size > 0 || excluded.size > 0
        ? {
            ...(pinned.size > 0 ? { pinned: [...pinned] } : {}),
            ...(excluded.size > 0 ? { excluded: [...excluded] } : {}),
          }
        : undefined;
    const updated: Book = { ...current, updatedAt: Date.now() };
    if (overrides) updated.contextOverrides = overrides;
    else delete updated.contextOverrides;
    invalidateContextCache(current.id);
    commitBook(set, get, updated);
  },

  applyReviewEntities: entities => {
    const current = get().currentBook;
    if (!current) return;
    const history = buildCharacterHistoryEntries(
      current.entities.characters,
      entities.characters,
      { source: 'import', timestamp: Date.now() }
    );
    const updated = appendCharacterHistory(
      { ...current, entities, updatedAt: Date.now() },
      history
    );
    commitBook(set, get, updated);
  },

  setChapterAnalysisPayload: (chapterId, patch) => {
    const current = get().currentBook;
    if (!current) return;
    if (Object.keys(patch).length === 0) return;

    let found = false;
    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      found = true;
      const merged = {
        ...ch,
        analysisPayload: mergeChapterAnalysisPayload(ch.analysisPayload, patch),
      };
      // Жанровые нарушения с цитатой становятся якорными комментариями; без
      // цитаты остаются только в «Замечаниях», чтобы не плодить осиротевшие.
      const added = commentsFromCritique(
        merged.content,
        tryParseCritique(merged.analysisPayload.critic ?? ''),
        merged.reviewComments
      );
      return added.length > 0
        ? { ...merged, reviewComments: [...(merged.reviewComments ?? []), ...added] }
        : merged;
    });
    if (!found) return;

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    commitBook(set, get, updated, { skipBookList: true });
  },

  };
}
