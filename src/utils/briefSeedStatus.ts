import type { Book } from '../types/book';
import { buildBriefSeed } from './briefSeed';
import { normalizeChapterTitle } from './chapterTitle';

/**
 * Провенанс «структура из брифа уже создана».
 *
 * Основной путь — отметка `Book.briefSeedAppliedAt`, которую ставит `applyBriefSeed`
 * и снимает повторный разбор брифа. Для книг, созданных до появления отметки,
 * работает эвристика: последние N глав книги совпадают по названиям с
 * детерминированным сидом того же брифа (сид дописывается в конец, написанные
 * главы остаются первыми).
 */
export function isBriefStructureCreated(book: Book | null | undefined): boolean {
  if (!book) return false;
  if (typeof book.briefSeedAppliedAt === 'number') return true;
  if (!book.creativeBrief) return false;

  const seed = buildBriefSeed(book.creativeBrief, book.generationConfig?.targetChapterCount);
  if (seed.chapters.length === 0) return false;

  const chapters = book.chapters ?? [];
  if (chapters.length < seed.chapters.length) return false;

  const tail = chapters.slice(chapters.length - seed.chapters.length);
  return tail.every((chapter, index) => {
    const expected = normalizeChapterTitle(seed.chapters[index].title);
    return normalizeChapterTitle(chapter.title) === expected;
  });
}
