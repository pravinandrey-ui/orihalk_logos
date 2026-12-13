/**
 * Поиск по всей книге: главы, совпадения и контекст.
 *
 * Чистая функция без стора и UI: редактор и палитра команд получают один и тот
 * же результат. Замена остаётся отдельным шагом — поиск не правит текст.
 */
import type { Book } from '../types/book';
import { excludeStructuralMatches, findMatches } from './textSearch';

export interface BookSearchMatch {
  chapterId: string;
  chapterNumber: number;
  chapterTitle: string;
  /** Начало совпадения в тексте главы. */
  start: number;
  /** Конец, не включая. */
  end: number;
  /** До и после — по 40 знаков, без переносов строк. */
  before: string;
  after: string;
}

export interface BookSearchResult {
  query: string;
  matches: BookSearchMatch[];
  /** Сколько глав содержат хотя бы одно совпадение. */
  chapters: number;
  /** Совпадения обрезаны пределом; `true` — есть ещё. */
  truncated: boolean;
}

export interface BookSearchOptions {
  /** Максимум совпадений (по умолчанию 500). */
  limit?: number;
  /** Учитывать регистр (по умолчанию нет). */
  caseSensitive?: boolean;
}

const CONTEXT = 40;

function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function searchBook(
  book: Book | null | undefined,
  query: string,
  options: BookSearchOptions = {}
): BookSearchResult {
  const needle = query.trim();
  const limit = Math.max(1, Math.floor(options.limit ?? 500));
  if (!book || needle.length < 2) {
    return { query: needle, matches: [], chapters: 0, truncated: false };
  }
  const matches: BookSearchMatch[] = [];
  const chapterIds = new Set<string>();
  let truncated = false;

  for (const chapter of book.chapters) {
    const content = chapter.content || '';
    if (!content) continue;
    const found = excludeStructuralMatches(
      content,
      findMatches(content, needle, { caseSensitive: options.caseSensitive })
    );
    for (const match of found) {
      chapterIds.add(chapter.id);
      if (matches.length >= limit) {
        truncated = true;
        break;
      }
      matches.push({
        chapterId: chapter.id,
        chapterNumber: chapter.number,
        chapterTitle: chapter.title?.trim() || `Глава ${chapter.number}`,
        start: match.start,
        end: match.end,
        before: normalize(content.slice(Math.max(0, match.start - CONTEXT), match.start)),
        after: normalize(content.slice(match.end, match.end + CONTEXT)),
      });
    }
    if (truncated) break;
  }

  return { query: needle, matches, chapters: chapterIds.size, truncated };
}
