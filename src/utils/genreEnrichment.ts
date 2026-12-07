import { canonicalizeGenre } from '../data/genreAliases';
import type { GenreDetail } from './catalogOverlay';

/**
 * Импорт обогащения жанров из CSV/JSON в `genreDetails` оверлея Библиотеки.
 *
 * Восполняет утрату CSV-онтологии: описания, ориентиры и семейство можно
 * загрузить таблицей, которую легко править снаружи приложения. Разбор — строго
 * локальный (без ИИ и сети), поэтому результат предсказуем и его можно проверить
 * юнит-тестами.
 *
 * Поддерживаются два формата:
 *
 *  1. JSON — массив объектов `{ genre | name, description, landmarks[], family }`
 *     либо объект-словарь `{ "Детектив": { description, landmarks, family } }`.
 *  2. CSV — с заголовком, колонки в любом порядке. Обязательна одна из колонок
 *     `genre`/`жанр`; ориентиры — через `;`, `|` или `•`.
 */

interface GenreEnrichmentItem {
  /** Канонизированное имя жанра (GENRE_ALIASES сводит синонимы). */
  genre: string;
  detail: GenreDetail;
}

interface GenreEnrichmentResult {
  items: GenreEnrichmentItem[];
  /** Строки/записи, которые не удалось прочитать (для предпросмотра). */
  rejected: string[];
}

/** Ориентиры в одной ячейке CSV: поддержаны те же разделители, что и в справочнике. */
export function splitLandmarks(value: string): string[] {
  return value
    .split(/[;|•\n]+/)
    .map(item => item.trim())
    .filter(Boolean);
}

function normalizeDetail(input: {
  description?: unknown;
  landmarks?: unknown;
  family?: unknown;
}): GenreDetail | null {
  const description =
    typeof input.description === 'string' && input.description.trim()
      ? input.description.trim()
      : undefined;
  let landmarks: string[] | undefined;
  if (Array.isArray(input.landmarks)) {
    landmarks = input.landmarks
      .map(item => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean);
  } else if (typeof input.landmarks === 'string') {
    landmarks = splitLandmarks(input.landmarks);
  }
  const family =
    typeof input.family === 'string' && input.family.trim() ? input.family.trim() : undefined;

  const detail: GenreDetail = {};
  if (description) detail.description = description;
  if (landmarks && landmarks.length > 0) detail.landmarks = landmarks;
  if (family) detail.family = family;
  return Object.keys(detail).length > 0 ? detail : null;
}

/** Разбор JSON-формы (массив записей или словарь по жанрам). */
function parseJson(raw: string): GenreEnrichmentResult {
  const items: GenreEnrichmentItem[] = [];
  const rejected: string[] = [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return { items, rejected: [`Некорректный JSON: ${(error as Error).message}`] };
  }

  const entries: Array<{ genre: string; payload: Record<string, unknown> }> = [];
  if (Array.isArray(parsed)) {
    for (const row of parsed) {
      if (!row || typeof row !== 'object') {
        rejected.push(`Запись не объект: ${JSON.stringify(row)}`);
        continue;
      }
      const record = row as Record<string, unknown>;
      const genre =
        typeof record.genre === 'string'
          ? record.genre
          : typeof record.name === 'string'
            ? record.name
            : '';
      entries.push({ genre, payload: record });
    }
  } else if (parsed && typeof parsed === 'object') {
    for (const [genre, payload] of Object.entries(parsed as Record<string, unknown>)) {
      entries.push({
        genre,
        payload: payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {},
      });
    }
  } else {
    return { items, rejected: ['Ожидался массив или объект с обогащением жанров'] };
  }

  for (const entry of entries) {
    const genre = canonicalizeGenre(entry.genre);
    if (!genre) {
      rejected.push(`Не распознан жанр: «${entry.genre || '—'}»`);
      continue;
    }
    const detail = normalizeDetail(entry.payload);
    if (!detail) {
      rejected.push(`${genre}: нет ни описания, ни ориентиров, ни семейства`);
      continue;
    }
    items.push({ genre, detail });
  }

  return { items, rejected };
}

/**
 * Разбирает строку CSV с учётом кавычек: поля в двойных кавычках могут содержать
 * сам разделитель («Город, тело, тайна»), а `""` внутри значения — это кавычка.
 * Без этого описания с запятыми сдвигали бы колонки и обогащение попадало не туда.
 */
function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (inQuotes && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (char === delimiter && !inQuotes) {
      cells.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  cells.push(current);

  return cells.map(cell => cell.trim());
}

/** Разбор CSV с заголовком. Ориентиры в ячейке — через `;`/`|`/`•`. */
function parseCsv(raw: string): GenreEnrichmentResult {
  const items: GenreEnrichmentItem[] = [];
  const rejected: string[] = [];

  const lines = raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return { items, rejected: ['Файл пуст'] };

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const header = splitCsvLine(lines[0], delimiter).map(cell => cell.toLowerCase());
  const genreIndex = header.findIndex(cell => cell === 'genre' || cell === 'жанр');
  if (genreIndex < 0) {
    return { items, rejected: ['В заголовке нет колонки genre/жанр'] };
  }
  const descriptionIndex = header.findIndex(cell =>
    ['description', 'описание'].includes(cell)
  );
  const landmarksIndex = header.findIndex(cell =>
    ['landmarks', 'ориентиры'].includes(cell)
  );
  const familyIndex = header.findIndex(cell => ['family', 'семейство'].includes(cell));

  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line, delimiter);
    const rawGenre = cells[genreIndex] ?? '';
    const genre = canonicalizeGenre(rawGenre);
    if (!genre) {
      rejected.push(`Не распознан жанр: «${rawGenre || '—'}»`);
      continue;
    }
    const detail = normalizeDetail({
      description: cells[descriptionIndex],
      landmarks: cells[landmarksIndex],
      family: cells[familyIndex],
    });
    if (!detail) {
      rejected.push(`${genre}: пустая строка обогащения`);
      continue;
    }
    items.push({ genre, detail });
  }

  return { items, rejected };
}

/** Автоопределение формата: JSON начинается с `{`/`[`, иначе — CSV. */
export function parseGenreEnrichment(raw: string): GenreEnrichmentResult {
  const text = raw.trim();
  if (!text) return { items: [], rejected: ['Пустой ввод'] };
  return text.startsWith('{') || text.startsWith('[') ? parseJson(text) : parseCsv(text);
}
