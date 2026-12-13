/**
 * Замена по всей книге: план изменений, а не запись.
 *
 * Функция только считает, какие главы изменятся и на сколько. Запись идёт
 * единственным путём главы (`updateChapterContent`), со срезом истории; UI
 * спрашивает подтверждение до применения. Так замена не может «случайно»
 * переписать книгу и не заводит второй writer.
 */
import type { Book } from '../types/book';
import { excludeStructuralMatches, findMatches, replaceMatches } from './textSearch';

export interface BookReplaceChapterPlan {
  chapterId: string;
  chapterNumber: number;
  chapterTitle: string;
  /** Исходный текст — для одного шага «Отменить» после применения. */
  original: string;
  content: string;
  count: number;
}

export interface BookReplacePlan {
  query: string;
  replacement: string;
  chapters: BookReplaceChapterPlan[];
  total: number;
}

export interface BookReplaceOptions {
  caseSensitive?: boolean;
  /** Заменить только в одной главе (`null` — по всей книге). */
  chapterId?: string | null;
}

export function planBookReplace(
  book: Book | null | undefined,
  query: string,
  replacement: string,
  options: BookReplaceOptions = {}
): BookReplacePlan {
  const needle = query.trim();
  if (!book || needle.length < 2) {
    return { query: needle, replacement, chapters: [], total: 0 };
  }
  const chapters: BookReplaceChapterPlan[] = [];
  let total = 0;

  for (const chapter of book.chapters) {
    if (options.chapterId && chapter.id !== options.chapterId) continue;
    const content = chapter.content || '';
    if (!content) continue;
    const matches = excludeStructuralMatches(
      content,
      findMatches(content, needle, { caseSensitive: options.caseSensitive })
    );
    if (matches.length === 0) continue;
    const replaced = replaceMatches(content, matches, replacement);
    total += replaced.count;
    chapters.push({
      chapterId: chapter.id,
      chapterNumber: chapter.number,
      chapterTitle: chapter.title?.trim() || `Глава ${chapter.number}`,
      original: content,
      content: replaced.text,
      count: replaced.count,
    });
  }

  return { query: needle, replacement, chapters, total };
}
