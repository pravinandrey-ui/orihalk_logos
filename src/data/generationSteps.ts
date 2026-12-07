/**
 * Подписи шагов пайплайна (`GenerationStepId` → «План», «Текст», …).
 *
 * Живут в слое данных, а не в конфиге мастера книги: подписи нужны и жанровым
 * наборам (`data/genreSets.ts`), и мастеру, и тестам. Разметка данных не
 * импортирует — это держит ESLint (`data → components` запрещено).
 */
import type { GenerationStepId } from '../types/book';

/** Подписи шагов пайплайна (для мастера, степпера и подсказок жанров). */
export const STEP_LABELS: Record<GenerationStepId, string> = {
  plan: 'План',
  text: 'Текст',
  world: 'Мир',
  critique: 'Критика',
  revision: 'Ревизия',
};
