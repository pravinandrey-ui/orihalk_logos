import { z } from 'zod';

/**
 * Терпимое текстовое поле ответа модели.
 *
 * Модель отдаёт число или `null` наравне со строкой: один неверный тип не должен
 * ронять весь ответ, поэтому значение приводится к строке, а пустое — к `fallback`.
 * Модуль живёт отдельно от `schemas.ts`, потому что этим правилом пользуются
 * схемы разных агентов (идея книги, метаданные импорта).
 */
export const tolerateString = (fallback = '') =>
  z.preprocess(
    value => (value === undefined || value === null ? undefined : String(value)),
    z.string().default(fallback)
  );

/** Возрастные категории аудитории: те же значения, что в `TargetAudience`. */
export const AUDIENCE_AGES = ['children', 'ya', 'adult', 'na'] as const;
