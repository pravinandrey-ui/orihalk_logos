/**
 * Разовая граница «загруженных» глав для старых импортов.
 *
 * `ImportSource.chapterCount` появился позже первых импортов. Без него
 * `issueRelevance` определяет границу по времени записи каждой главы — это
 * работает, но остаётся догадкой, а не данными. Здесь граница фиксируется один
 * раз и больше не пересчитывается: новые главы после импорта снова требуют план.
 */
import type { Book, Chapter } from '../../types/book';
import { getBookById, getBookList, saveBookToStorage } from '../storage';

/** Допуск на запись главы в той же транзакции импорта. */
export const IMPORT_TIME_TOLERANCE_MS = 5_000;

/**
 * Сколько глав пришло из файла.
 *
 * Если у глав нет времени записи — считаем импортированными все главы, которые
 * есть сейчас: это старый документ, новых глав в нём ещё не было.
 */
export function importedChapterCount(
  chapters: Chapter[],
  importedAt?: number
): number {
  if (chapters.length === 0) return 0;
  if (typeof importedAt !== 'number' || !Number.isFinite(importedAt)) {
    return chapters.length;
  }
  const through = importedAt + IMPORT_TIME_TOLERANCE_MS;
  const count = chapters.filter(
    chapter =>
      typeof chapter.contentUpdatedAt === 'number' && chapter.contentUpdatedAt <= through
  ).length;
  // Ни одна глава не попала в окно — это не «импорт без глав», а документ без
  // времени. Не оставляем книгу с нулевой границей: она снова спрячет все главы.
  return count > 0 ? count : chapters.length;
}

/**
 * Проставить `chapterCount` всем импортированным книгам, где его нет.
 * Возвращает число обновлённых книг. Идемпотентна.
 */
export function backfillImportChapterCounts(): number {
  let updated = 0;
  for (const meta of getBookList()) {
    const book = getBookById(meta.id);
    if (!book?.importSource) continue;
    if (typeof book.importSource.chapterCount === 'number') continue;
    const count = importedChapterCount(book.chapters, book.importSource.importedAt);
    if (count <= 0) continue;
    const next: Book = {
      ...book,
      importSource: { ...book.importSource, chapterCount: count },
      updatedAt: Date.now(),
    };
    if (saveBookToStorage(next).success) updated += 1;
  }
  return updated;
}
