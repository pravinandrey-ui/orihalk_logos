import type { Book, Chapter } from '../types/book';

/**
 * Правило «какую главу открыть после планирования».
 *
 * Пользователь, планирующий следующую главу, в этот момент читает законченную
 * предыдущую: план записан, но приложение осталось там, где текста больше не
 * появится. Переход нужен только на главу *впереди* текущей и только если в ней
 * ещё нет текста — иначе мы бы уводили от написанного без спроса.
 *
 * Возвращает `null`, когда переходить некуда: самодеятельности здесь нет, а
 * откат перехода даёт тост с «Вернуться в главу N».
 */
export function resolveChapterToOpen(
  book: Book | null | undefined,
  plannedNumbers: number[],
  fromNumber: number
): Chapter | null {
  if (!book || plannedNumbers.length === 0) return null;

  const planned = new Set(plannedNumbers);
  const candidates = book.chapters
    .filter(ch => planned.has(ch.number))
    .filter(ch => ch.number > fromNumber)
    .filter(ch => !ch.content?.trim())
    .sort((a, b) => a.number - b.number);

  return candidates[0] ?? null;
}
