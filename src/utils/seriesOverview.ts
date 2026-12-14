/**
 * Обзор серии для модалки «Серия»: тома, итоги и общий канон.
 *
 * Чистый слой: принимает уже прочитанные книги, ничего не пишет. Правка канона
 * живёт в компоненте и store-действиях; здесь только сборка того, что видит
 * автор, и карта «книга → id сущности» для write-through.
 */
import type { Book } from '../types/book';
import { countWords } from './words';
import { buildSeriesBible, type SeriesBible } from './seriesBible';

export interface SeriesVolumeSummary {
  book: Book;
  period?: string;
  chapters: number;
  writtenChapters: number;
  words: number;
  completed: boolean;
}

export interface SeriesOverview {
  seriesId: string;
  volumes: SeriesVolumeSummary[];
  totalChapters: number;
  totalWritten: number;
  totalWords: number;
  bible: SeriesBible;
}

export function buildSeriesOverview(books: Book[] | null | undefined, seriesId: string): SeriesOverview {
  const volumes = (books ?? [])
    .filter(book => book.seriesId === seriesId)
    .slice()
    .sort((left, right) => left.createdAt - right.createdAt)
    .map(book => {
      const written = book.chapters.filter(chapter => (chapter.content || '').trim()).length;
      const words = book.chapters.reduce(
        (sum, chapter) => sum + (chapter.wordCount || countWords(chapter.content || '')),
        0
      );
      return {
        book,
        ...(book.seriesPeriod ? { period: book.seriesPeriod } : {}),
        chapters: book.chapters.length,
        writtenChapters: written,
        words,
        completed: Boolean(book.completedAt),
      };
    });
  return {
    seriesId,
    volumes,
    totalChapters: volumes.reduce((sum, volume) => sum + volume.chapters, 0),
    totalWritten: volumes.reduce((sum, volume) => sum + volume.writtenChapters, 0),
    totalWords: volumes.reduce((sum, volume) => sum + volume.words, 0),
    bible: buildSeriesBible(books, seriesId),
  };
}
