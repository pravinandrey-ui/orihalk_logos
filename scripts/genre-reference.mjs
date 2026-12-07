#!/usr/bin/env node
/**
 * Генератор `src/data/genreReference.ts` — справочника жанров.
 *
 * Источник данных: CSV-онтология «жанр · краткое описание · жанровые ориентиры»
 * (разовая выгрузка; в репозитории не хранится — файл удалён после генерации).
 * Синонимы и поджанры сводятся к канонам через таблицу `GENRE_ALIASES` из
 * `src/data/genreAliases.ts`, поэтому справочник и пикер используют один канон.
 *
 * Записи одного канона сливаются: описание берётся из первой строки, ориентиры
 * объединяются; «поглощённые» синонимы попадают в `aliases`. Для канонов, которых
 * нет в CSV (платформенные жанры каталога), создаётся запись с источником
 * `catalog` и пустым описанием.
 *
 * Использование:
 *   node scripts/genre-reference.mjs path/to/orientir.csv
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const ALIASES_PATH = resolve(ROOT, 'src/data/genreAliases.ts');
const OUTPUT_PATH = resolve(ROOT, 'src/data/genreReference.ts');

const csvPath = resolve(process.argv[2] ?? resolve(ROOT, 'my/orientir.csv'));

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Извлекает таблицу алиасов из `genreAliases.ts` (простые строки `key: 'canon',`). */
function parseAliases(source) {
  const re = /^\s*(?:'([^']+)'|([A-Za-zА-Яа-яЁё0-9_\-\s]+?))\s*:\s*'([^']+)',\s*$/gm;
  const entries = [];
  let match;
  while ((match = re.exec(source)) !== null) {
    entries.push({ key: (match[1] ?? match[2] ?? '').trim(), canon: match[3] });
  }
  return entries;
}

function normalizeKey(raw) {
  return raw
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:!?()«»"'`]+|[\s.,;:!?()«»"'`]+$/g, '')
    .trim();
}

/** Разбор CSV-строки с поддержкой кавычек (поля разделены запятыми). */
function parseCsvLine(line) {
  const fields = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

function main() {
  const aliases = parseAliases(readFileSync(ALIASES_PATH, 'utf8'));
  const byKey = new Map(aliases.map(a => [normalizeKey(a.key), a.canon]));
  const canonicalize = raw => {
    const trimmed = (raw ?? '').trim();
    return trimmed ? byKey.get(normalizeKey(trimmed)) ?? trimmed : '';
  };

  const csv = readFileSync(csvPath, 'utf8');
  const rows = csv
    .split(/\r?\n/)
    .filter(line => line.trim().length > 0)
    .slice(1)
    .map(parseCsvLine);

  const data = new Map();
  const csvCanons = new Set();
  for (const [rawName, description, landmarks] of rows) {
    const name = canonicalize(rawName);
    if (!name) continue;
    csvCanons.add(name);
    const parts = (landmarks ?? '')
      .split(';')
      .map(item => item.trim())
      .filter(Boolean);
    const existing = data.get(name);
    if (existing) {
      existing.landmarks = Array.from(new Set([...existing.landmarks, ...parts]));
      if (!existing.description && description) existing.description = description.trim();
    } else {
      data.set(name, {
        name,
        description: (description ?? '').trim(),
        landmarks: parts,
        source: 'csv',
      });
    }
  }

  const aliasesByCanon = new Map();
  for (const { key, canon } of aliases) {
    const list = aliasesByCanon.get(canon) ?? [];
    if (key.toLowerCase() !== canon.toLowerCase()) list.push(key);
    aliasesByCanon.set(canon, list);
  }

  const allCanons = Array.from(new Set(aliases.map(a => a.canon)));
  for (const name of allCanons.filter(c => !csvCanons.has(c))) {
    if (!data.has(name)) data.set(name, { name, description: '', landmarks: [], source: 'catalog' });
  }

  const ordered = Array.from(data.values()).sort((a, b) => compare(a.name, b.name));
  const entryLines = ordered
    .map(entry => {
      const aliasList = (aliasesByCanon.get(entry.name) ?? []).slice().sort(compare);
      return [
        `  ${JSON.stringify(entry.name)}: {`,
        `    name: ${JSON.stringify(entry.name)},`,
        `    description: ${JSON.stringify(entry.description)},`,
        `    landmarks: ${JSON.stringify(entry.landmarks)},`,
        `    aliases: ${JSON.stringify(aliasList)},`,
        `    source: ${JSON.stringify(entry.source)},`,
        '  },',
      ].join('\n');
    })
    .join('\n');

  const output = `/* eslint-disable */
/**
 * Справочник жанров — единственный источник описаний и ориентиров.
 *
 * СГЕНЕРИРОВАНО скриптом \`scripts/genre-reference.mjs\` из CSV-онтологии
 * (жанр · краткое описание · жанровые ориентиры) со слиянием синонимов через
 * \`src/data/genreAliases.ts\`. Не редактируйте файл вручную — перегенерируйте.
 */
import { GENRE_GROUPS } from './genreAliases';

export type GenreSource = 'csv' | 'catalog' | 'custom';

export interface GenreReferenceEntry {
  /** Каноническое имя жанра. */
  name: string;
  /** Краткое описание (одна фраза). */
  description: string;
  /** Жанровые ориентиры — авторы и произведения-эталоны. */
  landmarks: string[];
  /** Семейство жанров (группа пикера/справочника). */
  family: string;
  /** Поглощённые синонимы и поджанры, сведённые к этому канону. */
  aliases: string[];
  /** Происхождение записи: CSV-онтология или каталог авторов. */
  source: GenreSource;
}

interface GenreReferenceData {
  name: string;
  description: string;
  landmarks: string[];
  aliases: string[];
  source: Exclude<GenreSource, 'custom'>;
}

/** Сырые данные справочника (без производного семейства). */
const GENRE_REFERENCE_DATA: Record<string, GenreReferenceData> = {
${entryLines}
};

const FAMILY_BY_GENRE: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const [family, genres] of Object.entries(GENRE_GROUPS)) {
    for (const genre of genres) if (!map[genre]) map[genre] = family;
  }
  return map;
})();

/** Справочник жанров: канон → описание, ориентиры, семейство, синонимы, источник. */
export const GENRE_REFERENCE: Readonly<Record<string, GenreReferenceEntry>> = Object.freeze(
  Object.fromEntries(
    Object.entries(GENRE_REFERENCE_DATA).map(([name, entry]) => [
      name,
      { ...entry, family: FAMILY_BY_GENRE[name] ?? 'Прочее' },
    ])
  )
);

/** Справочная запись канонического жанра (или \`null\`, если жанр свой/неизвестный). */
export function getGenreInfo(name: string): GenreReferenceEntry | null {
  if (!name) return null;
  return GENRE_REFERENCE[name] ?? null;
}

/** Семейства жанров в порядке объявления \`GENRE_GROUPS\`. */
export function getGenreFamilies(): string[] {
  return Object.keys(GENRE_GROUPS);
}

/** Записи справочника одного семейства, по алфавиту. */
export function getGenresByFamily(family: string): GenreReferenceEntry[] {
  return Object.values(GENRE_REFERENCE)
    .filter(entry => entry.family === family)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
`;

  writeFileSync(OUTPUT_PATH, output, 'utf8');
  console.log(`Жанров в справочнике: ${ordered.length} (CSV: ${csvCanons.size})`);
}

main();
