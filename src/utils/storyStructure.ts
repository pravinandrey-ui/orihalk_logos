/**
 * Структура сборника: рассказы как явные группы глав.
 *
 * Границы рассказа — **смежные** главы с одинаковым `Chapter.storyId`, поэтому
 * отдельного «списка глав рассказа» нет: перенос главы меняет границы сам, а
 * порядок рассказов — это порядок первых глав. Модуль чистый (без React и
 * сторов), поэтому его покрывают юнит-тесты, а стор книги остаётся единственным
 * писателем.
 *
 * Для книг и рассказов (`kind !== 'collection'`) все функции возвращают пустую
 * структуру: данные рассказов у них не появляются.
 */
import type { Book, Chapter, StoryGroup } from '../types/book';
import { isStoriesStructure } from '../data/workTypes';
import { normalizeChaptersPerStory } from './collectionDefaults';
import { generateId } from './ids';

interface ResolvedStory {
  id: string;
  title: string;
  theme?: string;
  /** Главы рассказа в порядке книги (границы — смежные `storyId`). */
  chapters: Chapter[];
  /** Все главы рассказа написаны (текст непустой). Производный факт. */
  written: boolean;
}

/** Подпись рассказа по умолчанию: пустое название не показывается в дереве. */
export function fallbackStoryTitle(number: number): string {
  return `Рассказ ${number}`;
}

function isWritten(chapters: Chapter[]): boolean {
  return chapters.length > 0 && chapters.every(ch => (ch.content || '').trim().length > 0);
}

/**
 * Группировка глав в рассказы. Неизвестный или пустой `storyId` относится к
 * первому рассказу — данные считаются уже починенными (`repairStoryStructure`),
 * а чтение не должно терять главы.
 */
export function resolveStories(book: Book | null | undefined): ResolvedStory[] {
  if (!book || !isStoriesStructure(book) || !book.stories?.length) return [];
  const known = new Set(book.stories.map(story => story.id));
  const fallbackId = book.stories[0].id;
  const groups = new Map<string, Chapter[]>();
  for (const story of book.stories) groups.set(story.id, []);
  for (const chapter of book.chapters) {
    const id = chapter.storyId && known.has(chapter.storyId) ? chapter.storyId : fallbackId;
    groups.get(id)?.push(chapter);
  }
  return book.stories.map((story, index) => {
    const chapters = groups.get(story.id) ?? [];
    return {
      id: story.id,
      title: story.title.trim() || fallbackStoryTitle(index + 1),
      ...(story.theme ? { theme: story.theme } : {}),
      chapters,
      written: isWritten(chapters),
    };
  });
}

/** Рассказ, к которому относится глава с номером `chapterNumber`. */
export function storyOfChapter(
  book: Book | null | undefined,
  chapterNumber: number
): ResolvedStory | null {
  if (!book) return null;
  const chapter = book.chapters.find(ch => ch.number === chapterNumber);
  if (!chapter) return null;
  const stories = resolveStories(book);
  return stories.find(story => story.chapters.some(ch => ch.id === chapter.id)) ?? null;
}

interface StoryPosition {
  /** Номер рассказа (1-based) и всего рассказов. */
  storyIndex: number;
  storyCount: number;
  /** Номер главы внутри рассказа (1-based) и всего глав в нём. */
  chapterIndex: number;
  chapterCount: number;
  storyTitle: string;
}

/** Позиция главы «рассказ K из N · глава J из M» (null — структуры нет). */
export function storyPosition(
  book: Book | null | undefined,
  chapterNumber: number
): StoryPosition | null {
  const stories = resolveStories(book);
  if (stories.length === 0) return null;
  const chapter = book?.chapters.find(ch => ch.number === chapterNumber);
  if (!chapter) return null;
  for (let i = 0; i < stories.length; i += 1) {
    const index = stories[i].chapters.findIndex(ch => ch.id === chapter.id);
    if (index >= 0) {
      return {
        storyIndex: i + 1,
        storyCount: stories.length,
        chapterIndex: index + 1,
        chapterCount: stories[i].chapters.length,
        storyTitle: stories[i].title,
      };
    }
  }
  return null;
}

interface CollectionProgress {
  storyCount: number;
  writtenStories: number;
  chapterCount: number;
  writtenChapters: number;
  /** Доля написанных глав, 0..100 (0 — рассказов нет). */
  percent: number;
}

/**
 * Прогресс сборника — производная от текста глав. Отдельного статуса «рассказ
 * финализирован» нет: обещание закрытого финала живёт в промптах, а интерфейс
 * показывает только факт.
 */
export function collectionProgress(book: Book | null | undefined): CollectionProgress {
  const stories = resolveStories(book);
  const chapterCount = book?.chapters.length ?? 0;
  const writtenChapters = book?.chapters.filter(ch => (ch.content || '').trim().length > 0).length ?? 0;
  return {
    storyCount: stories.length,
    writtenStories: stories.filter(story => story.written).length,
    chapterCount,
    writtenChapters,
    percent: chapterCount > 0 ? Math.round((writtenChapters / chapterCount) * 100) : 0,
  };
}

/**
 * id рассказа, к которому относится глава (undefined — структуры нет).
 *
 * `isStoriesStructure` проверяется явно: у книги/рассказа поля рассказов быть не
 * должно, даже если они там оказались (импорт, старая копия) — иначе глава
 * книги получила бы рассказ, которого у неё не может быть.
 */
export function storyIdOfChapter(
  book: Book | null | undefined,
  chapter: Pick<Chapter, 'storyId'> | null | undefined
): string | undefined {
  if (!book || !isStoriesStructure(book) || !book.stories?.length || !chapter?.storyId) {
    return undefined;
  }
  return book.stories.some(story => story.id === chapter.storyId) ? chapter.storyId : undefined;
}

/**
 * Рассказ для новой главы: рассказ активной главы, иначе первый рассказ.
 * `null` — у книги нет структуры рассказов.
 */
export function targetStoryId(book: Book | null | undefined, activeChapterId?: string | null): string | null {
  if (!book || !isStoriesStructure(book) || !book.stories?.length) return null;
  const active = activeChapterId
    ? book.chapters.find(ch => ch.id === activeChapterId)
    : book.chapters[book.chapters.length - 1];
  return storyIdOfChapter(book, active) ?? book.stories[0].id;
}

/**
 * Идемпотентная починка структуры рассказов.
 *
 *  - уникальные непустые id рассказов (дубли и пустые переиздаются);
 *  - пустые названия получают «Рассказ N»;
 *  - неизвестный `storyId` у главы → первый рассказ;
 *  - неразрывность: если рассказ «разорван», повторный отрезок относится к
 *    текущему открытому рассказу — границы остаются смежными;
 *  - `collectionConfig.chaptersPerStory` нормализуется.
 *
 * Для книги/рассказа данные рассказов не появляются — возвращается исходный
 * документ (важно для миграции: она не должна «трогать» отлаженные книги).
 */
export function repairStoryStructure(book: Book): Book {
  if (!isStoriesStructure(book)) return book;

  let changed = false;
  const seen = new Set<string>();
  const stories: StoryGroup[] = (book.stories ?? []).map((story, index) => {
    let id = story.id;
    if (!id || seen.has(id)) {
      id = generateId();
      changed = true;
    }
    seen.add(id);
    const title = (story.title || '').trim();
    const nextTitle = title || fallbackStoryTitle(index + 1);
    if (nextTitle !== story.title) changed = true;
    return {
      id,
      title: nextTitle,
      ...(story.theme !== undefined ? { theme: story.theme } : {}),
    };
  });

  if (stories.length === 0) {
    // Структуры ещё нет — создавать её миграцией нельзя: пустой сборник не
    // должен получить «фантомный» рассказ без глав.
    return book;
  }

  const known = new Set(stories.map(story => story.id));
  let openStoryId = stories[0].id;
  const visited = new Set<string>();
  const chapters = book.chapters.map((chapter, index) => {
    let storyId = chapter.storyId && known.has(chapter.storyId) ? chapter.storyId : undefined;
    if (!storyId) {
      storyId = index === 0 ? stories[0].id : openStoryId;
      changed = true;
    }
    if (index === 0) {
      visited.add(storyId);
    } else if (storyId !== openStoryId) {
      if (visited.has(storyId)) {
        // Рассказ вернулся после другого рассказа — разрываем? Нет: границы
        // должны быть смежными, поэтому глава остаётся в открытом рассказе.
        storyId = openStoryId;
        changed = true;
      } else {
        visited.add(storyId);
        openStoryId = storyId;
      }
    }
    return storyId === chapter.storyId ? chapter : { ...chapter, storyId };
  });

  const config = book.collectionConfig;
  const chaptersPerStory = normalizeChaptersPerStory(config?.chaptersPerStory);
  const needsConfig = !config || config.chaptersPerStory !== chaptersPerStory;
  if (needsConfig) changed = true;

  if (!changed) return book;
  return {
    ...book,
    stories,
    chapters,
    collectionConfig: { ...(config ?? {}), chaptersPerStory },
  };
}

/**
 * Можно ли тащить главу вообще.
 *
 * Единственная глава рассказа при перетаскивании унаследует рассказ соседей
 * (`storyIdForInsertIndex`), а её собственный рассказ останется без глав и
 * исчезнет из дерева — метаданные рассказа не должны пропадать молча. Правило
 * то же, что у удаления последней главы: сначала вторая глава, потом перенос.
 */
export function canDragChapter(book: Book | null | undefined, fromIndex: number): boolean {
  if (!book?.stories?.length) return true;
  const chapter = book.chapters[fromIndex];
  if (!chapter) return false;
  const storyId = storyIdOfChapter(book, chapter);
  if (!storyId) return true;
  const story = resolveStories(book).find(item => item.id === storyId);
  return !story || story.chapters.length > 1;
}

/**
 * Разрешён ли перенос главы `fromIndex` на место `toIndex`.
 *
 * Книги без рассказов переносятся свободно; у сборника перенос запрещён, если он
 * уносит единственную главу рассказа. Невалидный адрес и перенос «на себя» —
 * не перенос, а ничего: там запрещать нечего.
 */
export function canMoveChapter(
  book: Book | null | undefined,
  fromIndex: number,
  toIndex: number
): boolean {
  if (!book?.stories?.length) return true;
  const count = book.chapters.length;
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= count ||
    toIndex >= count ||
    fromIndex === toIndex
  ) {
    return true;
  }
  return canDragChapter(book, fromIndex);
}

/**
 * `storyId` для главы после переноса: границы рассказа задают соседи, поэтому
 * перетащенная глава наследует рассказ главы, оказавшейся перед ней (или после —
 * если перенесли в начало).
 */
export function storyIdForInsertIndex(
  book: Book,
  chaptersWithoutMoved: Chapter[],
  insertIndex: number
): string | undefined {
  if (!book.stories?.length) return undefined;
  const before = chaptersWithoutMoved[insertIndex - 1];
  const after = chaptersWithoutMoved[insertIndex];
  const neighbor = storyIdOfChapter(book, before) ?? storyIdOfChapter(book, after);
  return neighbor ?? book.stories[0].id;
}
