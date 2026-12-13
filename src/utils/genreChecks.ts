/**
 * Жанровые проверки по данным брифа: какие поля жанр чаще всего оставляет
 * пустыми. Это не оценка «правильный жанр/неправильный», а подсказка, где
 * архитектор начнёт импровизировать.
 *
 * Семантические пункты (fair play, HEA, dread) остаются критику: без модели их
 * нельзя проверить честно. Здесь — только то, что видно в структуре книги.
 */
import type { Book } from '../types/book';
import { BRIEF_COMPONENT_LABELS, type CreativeBrief } from '../types/creativeBrief';
import { getGenreCraftProfileForBook, type GenreCraftProfile } from '../data/genreCraft';

export interface GenreBriefGap {
  genre: string;
  promise: string;
  field: string;
  message: string;
}

/** Поля из `briefFocus`, которых нет в брифе; пустой массив — всё на месте. */
export function findGenreBriefGaps(book: Book | null | undefined): GenreBriefGap[] {
  if (!book) return [];
  const profile: GenreCraftProfile | undefined = getGenreCraftProfileForBook(book.genre);
  const brief: CreativeBrief | undefined = book.creativeBrief;
  if (!profile || !brief) return [];

  const gaps: GenreBriefGap[] = [];
  for (const label of profile.briefFocus) {
    const group = BRIEF_COMPONENT_LABELS.find(item => item.label === label);
    if (!group) continue;
    const filled = group.get(brief).some(item => item.trim().length > 0);
    if (filled) continue;
    gaps.push({
      genre: profile.genre,
      promise: profile.promise,
      field: group.label,
      message: `Жанр «${profile.genre}» обещает: ${profile.promise} Без поля «${group.label}» архитектор придумает его за автора.`,
    });
  }
  return gaps;
}
