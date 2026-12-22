/**
 * Срез стора «план главы и идеи»: правка плана и сценового плана, слияние
 * блока плана, вариант главы, идеи в работе и свои идеи автора. Вынесено из
 * `useBookStore`, запись идёт единым путём `commitBook`.
 */
import type { StoreApi } from 'zustand';
import type { Book, Chapter } from '../types/book';
import type { BookState } from './useBookStore';
import { commitBook } from './commitBook';
import { invalidateContextCache } from '../utils/contextBuilder';
import { mergePlanBlock } from '../utils/chapterPlan';
import { normalizeIdeas } from '../utils/chapterIdeas';
import { addVariantToBook } from '../utils/narrativeGraph';

type ChapterPlanActionKey =
  | 'updateChapterPlan'
  | 'appendChapterPlan'
  | 'addChapterVariant'
  | 'recordIdeasInWork'
  | 'addAuthorIdea'
  | 'removeAuthorIdea';

type ChapterPlanActions = Pick<BookState, ChapterPlanActionKey>;

export function createChapterPlanActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): ChapterPlanActions {
  return {
  updateChapterPlan: (chapterId, plan, scenePlan) => {
    const current = get().currentBook;
    if (!current) return;

    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      const next: Chapter =
        scenePlan === undefined
          ? { ...ch, plan }
          : scenePlan === null
            ? (() => {
                const { scenePlan: _drop, ...rest } = ch;
                return { ...rest, plan } as Chapter;
              })()
            : { ...ch, plan, scenePlan };
      if (!next.planStale) return next;
      const { planStale: _cleared, ...rest } = next;
      return rest as Chapter;
    });

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    invalidateContextCache(current.id);
    commitBook(set, get, updated);
  },

  appendChapterPlan: (chapterId, block) => {
    const current = get().currentBook;
    if (!current) return;

    const incoming = (block || '').trim();
    if (!incoming) return;

    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      // Слияние, а не дописывание: повторный перенос тех же идей не плодит
      // второй такой же блок, а свободный текст плана остаётся нетронутым.
      const next = { ...ch, plan: mergePlanBlock(ch.plan || '', incoming) };
      if (!next.planStale) return next;
      const { planStale: _cleared, ...rest } = next;
      return rest as Chapter;
    });

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    invalidateContextCache(current.id);
    commitBook(set, get, updated);
  },

  addChapterVariant: (chapterId, title) => {
    const current = get().currentBook;
    if (!current) return null;
    const updated = addVariantToBook(current, chapterId, title);
    if (!updated) return null;
    invalidateContextCache(current.id);
    commitBook(set, get, updated);
    const created = updated.chapters.find(
      chapter => !current.chapters.some(previous => previous.id === chapter.id)
    );
    return created?.id ?? null;
  },

  recordIdeasInWork: (chapterId, ideas) => {
    const current = get().currentBook;
    if (!current) return;

    const clean = normalizeIdeas(ideas);
    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      if (clean.length === 0) {
        // Пустой выбор = «в работу ничего не взято»: поле снимается целиком,
        // чтобы в документе книги не оставалось пустого массива.
        const { ideasInWork: _cleared, ...rest } = ch;
        return rest;
      }
      return { ...ch, ideasInWork: clean };
    });

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    commitBook(set, get, updated, { skipBookList: true });
  },

  addAuthorIdea: (chapterId, text) => {
    const current = get().currentBook;
    if (!current) return;

    const idea = normalizeIdeas([text])[0];
    if (!idea) return;

    let changed = false;
    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      const before = normalizeIdeas(ch.authorIdeas);
      const after = normalizeIdeas([...before, idea]);
      // Такая идея уже есть — дубль не повод переписывать книгу.
      if (after.length === before.length) return ch;
      changed = true;
      return { ...ch, authorIdeas: after };
    });
    if (!changed) return;

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    commitBook(set, get, updated, { skipBookList: true });
  },

  removeAuthorIdea: (chapterId, text) => {
    const current = get().currentBook;
    if (!current) return;

    const key = normalizeIdeas([text])[0]?.toLowerCase();
    if (!key) return;

    let changed = false;
    const chapters: Chapter[] = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      const before = normalizeIdeas(ch.authorIdeas);
      const after = before.filter(item => item.toLowerCase() !== key);
      if (after.length === before.length) return ch;
      changed = true;
      if (after.length === 0) {
        const { authorIdeas: _cleared, ...rest } = ch;
        return rest as Chapter;
      }
      return { ...ch, authorIdeas: after };
    });
    if (!changed) return;

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    commitBook(set, get, updated, { skipBookList: true });
  },

  };
}
