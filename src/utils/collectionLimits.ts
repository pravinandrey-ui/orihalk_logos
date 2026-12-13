/**
 * Пределы сборника — числа и их нормализация без зависимостей.
 *
 * Модуль-лист: его читают и `collectionDefaults` (объёмы, дефолты типа), и
 * `chapterVolume` (значения плейсхолдеров промптов), поэтому он не имеет права
 * импортировать ни один из них — иначе получился бы цикл.
 */
import type { Book } from '../types/book';

/** Минимум рассказов в сборнике (меньше — это уже не сборник). */
export const COLLECTION_STORY_MIN = 2;
/** Максимум рассказов в сборнике. */
export const COLLECTION_STORY_MAX = 24;
/** Сколько рассказов предлагается по умолчанию. */
export const DEFAULT_COLLECTION_STORY_COUNT = 5;

/** Минимум глав в рассказе. */
export const COLLECTION_CHAPTERS_PER_STORY_MIN = 1;
/** Максимум глав в рассказе: сборник — короткая форма, не роман. */
export const COLLECTION_CHAPTERS_PER_STORY_MAX = 2;
/** Сколько глав в рассказе предлагается по умолчанию. */
export const DEFAULT_CHAPTERS_PER_STORY = 2;

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, num));
}

/** Нормализует число рассказов (2–24): мусор и выход за границы → умолчание/границы. */
export function normalizeStoryCount(value: unknown): number {
  return clampInt(value, COLLECTION_STORY_MIN, COLLECTION_STORY_MAX, DEFAULT_COLLECTION_STORY_COUNT);
}

/** Нормализует число глав в рассказе (1–2). */
export function normalizeChaptersPerStory(value: unknown): number {
  return clampInt(
    value,
    COLLECTION_CHAPTERS_PER_STORY_MIN,
    COLLECTION_CHAPTERS_PER_STORY_MAX,
    DEFAULT_CHAPTERS_PER_STORY
  );
}

/** Число глав в рассказе из книги: из `collectionConfig`, иначе умолчание. */
export function resolveChaptersPerStory(book: Book | null | undefined): number {
  return normalizeChaptersPerStory(book?.collectionConfig?.chaptersPerStory);
}

/** Число рассказов книги: из `stories`, иначе умолчание (для промптов/оценок). */
export function resolveStoryCount(book: Book | null | undefined): number {
  return book?.stories?.length ?? DEFAULT_COLLECTION_STORY_COUNT;
}
