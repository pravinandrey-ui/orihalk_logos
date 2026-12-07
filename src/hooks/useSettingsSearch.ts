import { useMemo } from 'react';
import { useUiMode } from './useUiMode';
import { SETTINGS_ENTRIES, type SettingsEntry } from '../data/settingsRegistry';

export interface SettingsSearchResult {
  entry: SettingsEntry;
  score: number;
}

/**
 * Нормализация запроса: регистр, `ё`, лишние пробелы и знаки.
 *
 * Без неё «Тёмная тема» не находится по «темная», а «Ключи и модели API» — по
 * «api». Никаких новых зависимостей: сравнение идёт по нормализованным строкам.
 */
function normalizeSettingsQuery(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Оценка записи: название весит больше ключевых слов, ключевые слова — больше
 * описания. Все токены запроса обязаны найтись хоть где-то, иначе «тема
 * обложки» не должна выдавать «Вид и тему».
 */
function scoreSettingsEntry(entry: SettingsEntry, normalizedQuery: string): number {
  if (!normalizedQuery) return 0;
  const title = normalizeSettingsQuery(entry.title);
  const description = normalizeSettingsQuery(entry.description);
  const keywords = entry.keywords.map(normalizeSettingsQuery);

  let score = 0;
  if (title === normalizedQuery) score += 200;
  else if (title.startsWith(normalizedQuery)) score += 90;
  else if (title.includes(normalizedQuery)) score += 60;

  for (const token of normalizedQuery.split(' ')) {
    if (!token) continue;
    if (title.includes(token)) score += 30;
    else if (keywords.some(keyword => keyword.includes(token))) score += 22;
    else if (description.includes(token)) score += 10;
    else return 0;
  }
  return score;
}

/**
 * Поиск по реестру настроек.
 *
 * Источник — реестр, а не DOM: поэтому находятся и карточки страницы, и входы в
 * «Детали», и диалоги. Тонкие записи (`expertOnly`) в простом режиме не
 * находятся вовсе — иначе поиск выдавал бы пункт, которого в интерфейсе нет.
 */
export function useSettingsSearch(query: string): SettingsSearchResult[] {
  const { isExpert } = useUiMode();
  return useMemo(() => {
    const normalized = normalizeSettingsQuery(query);
    if (!normalized) return [];
    return SETTINGS_ENTRIES.filter(entry => isExpert || !entry.expertOnly)
      .map(entry => ({ entry, score: scoreSettingsEntry(entry, normalized) }))
      .filter(result => result.score > 0)
      .sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title));
  }, [query, isExpert]);
}
