/**
 * Общие хелперы для полей «канон + лор» сущностей Библии (§2).
 *
 * Используются стором книги (`useBookStore`), переносом диффов
 * (`utils/entityDiffMerge`) и сжатием Библии — чтобы маршрутизация обновлений
 * была одинаковой везде.
 */

import { collapseWhitespace } from './strings';

/** Рекомендуемая длина короткой каноничной сводки `description` (символы). */
export const DESCRIPTION_SUMMARY_LIMIT = 300;

/** Лимит «как именно закрыта» у сюжетной линии (символы). */
const RESOLUTION_SUMMARY_LIMIT = 300;

/** Порог «длинного лора»: при превышении сущность предлагается к ИИ-сжатию. */
export const LONG_DETAILS_LIMIT = 600;

/**
 * Нормализация текста для проверки цитаты: регистр, пробелы и типографика.
 *
 * Модель копирует цитату «на глаз»: кавычки, тире и NBSP у неё плывут. Без
 * сведения к одному виду дословная цитата не находилась, и корректная правка
 * отбрасывалась как «quote-not-found».
 */
export function normalizeForQuoteMatch(text: string): string {
  return collapseWhitespace((text || '').toLowerCase())
    .replace(/[«»„“”‟"]/g, '"')
    .replace(/[‘’‚‛']/g, "'")
    .replace(/[–—―−]/g, '-');
}

/** Убирает пустые факты и дубликаты (сравнение без учёта регистра и краевых пробелов). */
function normalizeFacts(facts?: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of facts || []) {
    const fact = (raw || '').trim();
    if (!fact) continue;
    const key = fact.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(fact);
  }
  return result;
}

/** Объединяет существующие и новые инварианты с дедупликацией. */
export function mergeCanonFacts(existing?: string[], incoming?: string[]): string[] {
  return normalizeFacts([...(existing || []), ...(incoming || [])]);
}

/**
 * Дописывает лор-заметку в `details` с меткой главы (`[Гл. N] …`). Повторная
 * заметка из той же главы не дублируется. Если добавлять нечего — возвращает
 * исходный `details` без изменений.
 */
export function appendLore(
  existingDetails: string | undefined,
  note: string | undefined,
  chapterNumber: number
): string | undefined {
  const trimmed = (note || '').trim();
  if (!trimmed) return existingDetails;

  const entry = `[Гл. ${chapterNumber}] ${trimmed}`;
  const existing = (existingDetails || '').trim();
  if (!existing) return entry;
  if (existing.includes(entry)) return existing;
  return `${existing}\n${entry}`;
}

/**
 * «Как именно закрыта» — один короткий абзац. Модель любит писать развёрнуто,
 * а поле живёт в контексте всех агентов, поэтому текст нормализуется (пробелы) и
 * обрезается по лимиту без «рваного» слова.
 */
export function normalizeResolutionSummary(raw: unknown): string | undefined {
  const text = typeof raw === 'string' ? collapseWhitespace(raw) : '';
  if (!text) return undefined;
  if (text.length <= RESOLUTION_SUMMARY_LIMIT) return text;
  const slice = text.slice(0, RESOLUTION_SUMMARY_LIMIT);
  const lastSpace = slice.lastIndexOf(' ');
  return `${(lastSpace > 40 ? slice.slice(0, lastSpace) : slice).trimEnd()}…`;
}
