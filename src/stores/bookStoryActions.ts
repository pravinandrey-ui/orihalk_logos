/**
 * Экшены рассказов — чистые функции над документом книги.
 *
 * Стор (`useBookStore`) остаётся единственным писателем и делает ровно одну
 * запись на действие; правила структуры (границы рассказа — смежные главы,
 * нумерация, запрет удалить последнюю главу единственного рассказа, идемпотентная
 * починка) живут здесь и покрыты тестами. Вынесено из стора не «для красоты»:
 * бюджет `useBookStore.ts` на пределе, а логика рассказов — отдельный шов.
 */
import type { Book, Chapter, NarrativeBranch, StoryGroup } from '../types/book';
import { normalizeChaptersPerStory } from '../utils/collectionDefaults';
import { generateId } from '../utils/ids';
import { normalizeChapterTitle } from '../utils/chapterTitle';
import { projectNumbersFor } from '../utils/narrativeGraph';
import {
  canMoveChapter,
  fallbackStoryTitle,
  repairStoryStructure,
  resolveStories,
  storyIdForInsertIndex,
  storyIdOfChapter,
} from '../utils/storyStructure';

/** Глава-заготовка рассказа: пустой текст и пустой план (план даст архитектор/автор). */
function emptyChapter(number: number, title: string, storyId?: string): Chapter {
  return {
    id: generateId(),
    number,
    title: normalizeChapterTitle(title, `Глава ${number}`),
    plan: '',
    content: '',
    ...(storyId ? { storyId } : {}),
    entitiesChanged: [],
    contentHistory: [],
    wordCount: 0,
  };
}

/**
 * Перенумерация глав: номера всегда 1..N и совпадают с порядком чтения.
 *
 * Считает её граф повествования (`projectNumbersFor`) — **единственный** источник
 * порядка: у книги без веток он даёт ровно прежний линейный номер, у книги с
 * ветками варианты получают свои позиции, а не «номер в конце книги».
 */
export function renumberChapters(
  chapters: Chapter[],
  branches?: NarrativeBranch[]
): Chapter[] {
  return projectNumbersFor(chapters, branches);
}

export interface StoryOutlineInput {
  title: string;
  theme?: string;
  chapters: Array<{ title: string; plan: string }>;
}

/**
 * Структура сборника от «Архитектора книги»: рассказы с темами и планами глав.
 * Заменяет структуру целиком (вызывается при создании/перестройке сборника).
 */
export function applyCollectionOutlineToBook(book: Book, outline: StoryOutlineInput[]): Book {
  const stories: StoryGroup[] = [];
  const chapters: Chapter[] = [];
  let number = 0;
  let maxChapters = 1;

  outline.forEach((item, storyIndex) => {
    const storyId = generateId();
    stories.push({
      id: storyId,
      title: (item.title || '').trim() || fallbackStoryTitle(storyIndex + 1),
      ...(item.theme ? { theme: item.theme } : {}),
    });
    const planned = item.chapters.length > 0 ? item.chapters : [{ title: '', plan: '' }];
    maxChapters = Math.max(maxChapters, planned.length);
    planned.forEach((chapter, chapterIndex) => {
      number += 1;
      chapters.push({
        id: generateId(),
        number,
        title: normalizeChapterTitle(
          chapter.title,
          `Глава ${chapterIndex + 1}`
        ),
        plan: chapter.plan?.trim() || '',
        content: '',
        storyId,
        entitiesChanged: [],
        contentHistory: [],
        wordCount: 0,
      });
    });
  });

  const chaptersPerStory = normalizeChaptersPerStory(
    book.collectionConfig?.chaptersPerStory ?? maxChapters
  );

  return {
    ...book,
    stories,
    chapters,
    collectionConfig: {
      ...(book.collectionConfig ?? {}),
      chaptersPerStory,
    },
    updatedAt: Date.now(),
  };
}

/** Новый рассказ: заголовок, тема и одна глава-заготовка. */
export function addStoryToBook(book: Book, input?: { title?: string; theme?: string }): Book {
  const repaired = repairStoryStructure(book);
  const stories = repaired.stories ?? [];
  const storyId = generateId();
  const story: StoryGroup = {
    id: storyId,
    title: (input?.title || '').trim() || fallbackStoryTitle(stories.length + 1),
    ...(input?.theme ? { theme: input.theme } : {}),
  };
  const nextNumber = repaired.chapters.length + 1;
  const chapters = [...repaired.chapters, emptyChapter(nextNumber, `Глава 1`, storyId)];
  return {
    ...repaired,
    stories: [...stories, story],
    chapters,
    updatedAt: Date.now(),
  };
}

/** Правка названия/темы рассказа (пустое название заменяется подписью по порядку). */
export function updateStoryInBook(
  book: Book,
  storyId: string,
  patch: { title?: string; theme?: string }
): Book {
  const stories = book.stories ?? [];
  const index = stories.findIndex(story => story.id === storyId);
  if (index < 0) return book;
  const next: StoryGroup = {
    ...stories[index],
    ...(patch.title !== undefined
      ? { title: patch.title.trim() || fallbackStoryTitle(index + 1) }
      : {}),
    ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
  };
  if (next.theme === '') delete next.theme;
  const updatedStories = stories.map((story, i) => (i === index ? next : story));
  return { ...book, stories: updatedStories, updatedAt: Date.now() };
}

/**
 * Удаление рассказа вместе с его главами. Последний рассказ удалить нельзя:
 * сборник без рассказов — не сборник (кнопка в интерфейсе гаснет по этому же
 * правилу).
 */
export function deleteStoryFromBook(book: Book, storyId: string): Book | null {
  const stories = book.stories ?? [];
  if (stories.length <= 1) return null;
  if (!stories.some(story => story.id === storyId)) return book;
  const remainingStories = stories.filter(story => story.id !== storyId);
  const remainingChapters = renumberChapters(
    book.chapters.filter(chapter => chapter.storyId !== storyId),
    book.branches
  );
  if (remainingChapters.length === 0) return null;
  return {
    ...book,
    stories: remainingStories,
    chapters: remainingChapters,
    updatedAt: Date.now(),
  };
}

/**
 * Перенос главы в дереве с сохранением смежности рассказов: глава наследует
 * рассказ соседей на новом месте.
 *
 * Инвариант держит **стор**, а не только интерфейс: перенос, который уносит
 * единственную главу рассказа, возвращает книгу без изменений (рассказ не
 * должен остаться «0 из 0»).
 */
export function reorderChaptersKeepingStories(book: Book, fromIndex: number, toIndex: number): Book {
  if (!canMoveChapter(book, fromIndex, toIndex)) return book;
  const chapters = [...book.chapters];
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= chapters.length ||
    toIndex >= chapters.length ||
    fromIndex === toIndex
  ) {
    return book;
  }
  const [moved] = chapters.splice(fromIndex, 1);
  chapters.splice(toIndex, 0, moved);
  const storyId = storyIdForInsertIndex(book, chapters.filter(ch => ch.id !== moved.id), toIndex);
  const withStory = chapters.map(ch =>
    ch.id === moved.id && storyId && ch.storyId !== storyId ? { ...ch, storyId } : ch
  );
  return { ...book, chapters: renumberChapters(withStory, book.branches), updatedAt: Date.now() };
}

/**
 * Удаление главы: у сборника запрещено удалять последнюю главу рассказа, иначе
 * рассказ исчезает из дерева (у него нет ни одной главы) и порядок рассказов
 * теряет смысл. Последнюю главу единственного рассказа тоже удалять нельзя.
 */
function canDeleteChapter(book: Book, chapterId: string): boolean {
  if (book.chapters.length <= 1) return false;
  if (!book.stories?.length) return true;
  const chapter = book.chapters.find(ch => ch.id === chapterId);
  if (!chapter) return false;
  const storyId = storyIdOfChapter(book, chapter);
  if (!storyId) return true;
  const story = resolveStories(book).find(item => item.id === storyId);
  if (!story || story.chapters.length > 1) return true;
  // Последняя глава рассказа: удаляем рассказ целиком, если он не единственный.
  return (book.stories?.length ?? 0) > 1;
}

/** Удаление главы с сохранением структуры рассказов (последняя глава → рассказ). */
export function deleteChapterKeepingStories(book: Book, chapterId: string): Book | null {
  if (!canDeleteChapter(book, chapterId)) return null;
  const chapter = book.chapters.find(ch => ch.id === chapterId);
  if (!chapter) return null;
  const storyId = storyIdOfChapter(book, chapter);

  if (storyId && book.stories) {
    const story = resolveStories(book).find(item => item.id === storyId);
    if (story && story.chapters.length === 1) {
      // Удаляем рассказ вместе с его единственной главой.
      const stories = book.stories.filter(item => item.id !== storyId);
      const chapters = renumberChapters(
        book.chapters.filter(ch => ch.id !== chapterId),
        book.branches
      );
      if (chapters.length === 0 || stories.length === 0) return null;
      return { ...book, stories, chapters, updatedAt: Date.now() };
    }
  }

  const chapters = renumberChapters(
    book.chapters.filter(ch => ch.id !== chapterId),
    book.branches
  );
  if (chapters.length === 0) return null;
  return { ...book, chapters, updatedAt: Date.now() };
}

/** Глава добавляется в рассказ активной главы (а не «в конец книги»). */
export function addChapterToBook(book: Book, title?: string, storyId?: string): Book {
  const nextNumber = book.chapters.length + 1;
  const chapters = renumberChapters(
    [...book.chapters, emptyChapter(nextNumber, title?.trim() || `Глава ${nextNumber}`, storyId)],
    book.branches
  );
  return { ...book, chapters, updatedAt: Date.now() };
}

/** Общая рамка сборника (тема/атмосфера) — единственный источник для промптов. */
export function updateCollectionFrameInBook(book: Book, canon: string): Book {
  const trimmed = canon.trim();
  const config = { ...(book.collectionConfig ?? { chaptersPerStory: 1 }) };
  if (trimmed) config.canon = trimmed;
  else delete config.canon;
  return {
    ...book,
    collectionConfig: { ...config, chaptersPerStory: normalizeChaptersPerStory(config.chaptersPerStory) },
    updatedAt: Date.now(),
  };
}
