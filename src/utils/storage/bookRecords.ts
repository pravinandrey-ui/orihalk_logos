/**
 * Схема нормализованной книги: как документ раскладывается на записи и
 * собирается обратно.
 *
 * | Store | Ключ | Содержимое |
 * |---|---|---|
 * | `books` | `[bookId]` | шапка книги без `entities` и без текста глав |
 * | `chapters` | `[bookId, chapterId]` | `{ content, historyTail, snapshotCount }` |
 * | `entities` | `[bookId]` | `book.entities` |
 * | `snapshots` | `[bookId, chapterId, snapshotId]` | срез версии |
 *
 * Форма `Book.chapters` остаётся документной: её знают миграции, экспорт и
 * промпты. Между записями ездят **оболочки** глав — тот же `Chapter` без
 * `content`/`contentHistory` (у оболочки есть `historyCount`).
 */
import type { Book, Chapter, SceneVariant, VersionSnapshot } from '../../types/book';
import type { EntitiesState } from '../../types/entities';
import { materializeSnapshot } from '../chapterHistory';

/**
 * Оболочка главы: всё, кроме самого текста, журнала и его производных
 * (`wordCount`, `contentUpdatedAt`). Эти поля переезжают в запись главы, иначе
 * правка текста меняла бы шапку книги и переписывала запись `books`.
 */
type ChapterShell = Omit<
  Chapter,
  'content' | 'contentHistory' | 'wordCount' | 'contentUpdatedAt' | 'sceneVariants'
> & {
  /** Сколько срезов хранит журнал (полное число, не только загруженный хвост). */
  historyCount?: number;
};

/** Шапка книги: оболочки глав + всё, кроме Библии. */
export type BookShell = Omit<Book, 'chapters' | 'entities'> & {
  chapters: ChapterShell[];
};

/** Запись главы: текст, его производные, «хвост» журнала и полный счётчик срезов. */
export interface ChapterRecord {
  content: string;
  wordCount: number;
  contentUpdatedAt?: number;
  /** Альтернативные варианты сцен: лежат в записи главы, а не в шапке книги. */
  sceneVariants?: SceneVariant[][];
  historyTail: VersionSnapshot | null;
  snapshotCount: number;
}

/**
 * Хвост журнала — самый старый срез в памяти. Если он хранился патчем (после
 * обрезки), текст материализуется: без baseline цепочка нечитаема.
 */
export function buildHistoryTail(chapter: Chapter): VersionSnapshot | null {
  const chain = chapter.contentHistory ?? [];
  const oldest = chain[chain.length - 1];
  if (!oldest) return null;
  if (typeof oldest.content === 'string') return oldest;
  const text = materializeSnapshot(chain, oldest.id);
  return text === null ? oldest : { ...oldest, content: text, patch: undefined };
}

/**
 * Оболочка главы: без текста, журнала и его производных, но с полным числом
 * срезов (`historyCount`): дерево глав показывает «N версий», не читая записей.
 */
export function buildChapterShell(chapter: Chapter): ChapterShell {
  const {
    content: _content,
    contentHistory,
    wordCount: _words,
    contentUpdatedAt: _updated,
    sceneVariants: _variants,
    ...rest
  } = chapter;
  return { ...rest, historyCount: chapter.historyCount ?? contentHistory?.length ?? 0 };
}

/**
 * Документ → запись главы. `tail` передаётся, когда вызывающий уже знает хвост
 * цепочки: материализация патча — самая дорогая часть, и повторять её на каждой
 * правке текста нельзя.
 */
export function buildChapterRecord(
  chapter: Chapter,
  tail: VersionSnapshot | null = buildHistoryTail(chapter)
): ChapterRecord {
  return {
    content: chapter.content ?? '',
    wordCount: chapter.wordCount ?? 0,
    ...(typeof chapter.contentUpdatedAt === 'number'
      ? { contentUpdatedAt: chapter.contentUpdatedAt }
      : {}),
    ...(chapter.sceneVariants && chapter.sceneVariants.length > 0
      ? { sceneVariants: chapter.sceneVariants }
      : {}),
    historyTail: tail,
    snapshotCount: chapter.historyCount ?? chapter.contentHistory?.length ?? 0,
  };
}

/** Собрать документ из шапки, записей глав и Библии. */
export function assembleBookFromRecords(
  shell: BookShell,
  chapters: Map<string, ChapterRecord>,
  entities: EntitiesState | null
): Book {
  const assembled: Chapter[] = shell.chapters.map(shellChapter => {
    const { historyCount, ...rest } = shellChapter;
    const record = chapters.get(shellChapter.id);
    const total = historyCount ?? record?.snapshotCount ?? 0;
    return {
      ...rest,
      content: record?.content ?? '',
      contentHistory: record?.historyTail ? [record.historyTail] : [],
      wordCount: record?.wordCount ?? 0,
      ...(typeof record?.contentUpdatedAt === 'number'
        ? { contentUpdatedAt: record.contentUpdatedAt }
        : {}),
      ...(record?.sceneVariants ? { sceneVariants: record.sceneVariants } : {}),
      ...(total > 0 ? { historyCount: total } : {}),
    } as Chapter;
  });

  return {
    ...shell,
    entities: entities ?? { characters: [], locations: [], items: [], plotLines: [] },
    chapters: assembled,
  };
}
