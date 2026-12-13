import { z } from 'zod';
import {
  AuthorStylePreset,
  QuoteSourceSchema,
  StyleOperators,
  TempoSchema,
} from '../data/schemas';
import { canonicalizeGenre } from '../data/genreAliases';
import type { GenreDetail } from './catalogOverlay';
import { parseExternalResponse } from './externalPrompt';
import { useLibraryStore } from '../stores/useLibraryStore';
import type { LibraryImportChannel } from '../types/libraryImport';
import type { GenerationChannel } from '../types/book';

/**
 * Обработчики импорта Библиотеки через ИИ: батч-схемы (устойчивые к «обёрткам»
 * и починенному JSON), парсеры поверх `parseExternalResponse` и `apply*`-хелперы,
 * которые пишут в стор (единственная точка записи оверлея).
 */

/* ---------------------------- Примитивы --------------------------- */

/** Терпимо приводит значение к строке (null/undefined → пустая строка). */
const looseString = () =>
  z.preprocess(
    value => (typeof value === 'string' ? value : value == null ? '' : String(value)),
    z.string()
  );

/** Терпимо приводит значение к массиву непустых обрезанных строк. */
const looseStringArray = () =>
  z.preprocess(
    value =>
      Array.isArray(value)
        ? value
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .map(item => item.trim())
        : typeof value === 'string' && value.trim()
          ? [value.trim()]
          : [],
    z.array(z.string())
  );

/* ----------------------------- Схемы ------------------------------ */

/** Операторы стиля в импорте: мягче каталожных (antiPatterns может быть пустым). */
const ImportStyleOperatorsSchema = z.object({
  syntax: looseString().pipe(z.string().min(1)),
  lexicon: looseString().pipe(z.string().min(1)),
  metaphor: looseString().pipe(z.string().min(1)),
  tempo: TempoSchema,
  pov: looseString().pipe(z.string().min(1)),
  tonality: looseString().pipe(z.string().min(1)),
  sampleQuote: looseString().optional(),
  quoteSource: QuoteSourceSchema.optional(),
  antiPatterns: looseStringArray(),
});

/** Запись о жанре (`family` опционально). */
const GenreEntrySchema = z.object({
  name: looseString().pipe(z.string().min(1)),
  description: looseString(),
  landmarks: looseStringArray(),
  family: looseString().optional(),
});

/** Стилевой пресет (`id` присваивает стор). */
const PresetBatchItemSchema = z.object({
  name: looseString().pipe(z.string().min(1)),
  genre: looseString().optional(),
  style: ImportStyleOperatorsSchema,
});

type ImportedGenre = { name: string; description: string; landmarks: string[]; family?: string };
type ImportedPreset = Omit<AuthorStylePreset, 'id'>;

/** Отклонённый элемент пачки: индекс в массиве ответа + читаемая причина. */
interface RejectedBatchItem {
  index: number;
  name?: string;
  error: string;
}

/** Результат разбора пачки: принятые элементы + поимённо отклонённые. */
interface BatchParseResult<T> {
  items: T[];
  rejected: RejectedBatchItem[];
}

/* --------------------------- Разбор ------------------------------- */

/** Ключи-обёртки, в которых модель может вернуть массив. */
const WRAPPER_KEYS = ['authors', 'genres', 'presets', 'items', 'data', 'results', 'styles'];

/** Достаёт массив из ответа: сам массив, обёртка `{ authors: [...] }` или один объект. */
export function extractBatchArray(json: unknown): unknown[] {
  if (Array.isArray(json)) return json;
  if (json && typeof json === 'object') {
    for (const key of WRAPPER_KEYS) {
      const value = (json as Record<string, unknown>)[key];
      if (Array.isArray(value)) return value;
    }
    return [json];
  }
  return [];
}

function formatIssues(error: z.ZodError, fallback: string): string {
  return error.issues
    .map(issue => `${issue.path.join('.') || fallback} — ${issue.message}`)
    .slice(0, 3)
    .join('; ');
}

/** Общий разбор пачки: строгая Zod-валидация каждого элемента с поимёнными отказами. */
function parseBatch<T>(
  raw: string,
  schema: z.ZodType<T, unknown>,
  label: string
): BatchParseResult<T> {
  const parsed = parseExternalResponse(raw, 'json');
  const array = extractBatchArray(parsed.json);
  const items: T[] = [];
  const rejected: RejectedBatchItem[] = [];

  array.forEach((item, index) => {
    const result = schema.safeParse(item);
    if (result.success) {
      items.push(result.data);
      return;
    }
    const rawName = (item as { name?: unknown })?.name;
    rejected.push({
      index,
      name: typeof rawName === 'string' && rawName.trim() ? rawName.trim() : undefined,
      error: formatIssues(result.error, label),
    });
  });

  return { items, rejected };
}

/** Разбирает пачку жанров из ответа (JSON-массив или обёртка). */
export function parseGenresBatch(raw: string): BatchParseResult<ImportedGenre> {
  return parseBatch(raw, GenreEntrySchema, 'жанр');
}

/** Разбирает пачку стилевых пресетов из ответа (JSON-массив или обёртка). */
export function parsePresetsBatch(raw: string): BatchParseResult<ImportedPreset> {
  return parseBatch(raw, PresetBatchItemSchema, 'пресет');
}

/* ---------------------------- Канал ------------------------------- */

/**
 * Какой канал открывать в мастере по умолчанию.
 *
 * Сессия рабочей зоны сильнее сохранённой привычки: «работаю через чат» должно
 * перебивать прошлый выбор (сама привычка не стирается и вернётся при сессии
 * «Пайплайн»). Дальше сохранённый выбор уважается, но «API без ключа»
 * бессмысленен: генерация не стартует, поэтому такой запрос честно сводится к
 * внешнему чату. Если выбора ещё нет, канал — API при наличии ключа.
 */
export function resolveImportChannel(
  saved: LibraryImportChannel | null | undefined,
  hasKey: boolean,
  session: GenerationChannel = 'pipeline'
): LibraryImportChannel {
  if (session === 'external') return 'external';
  if (session === 'api') return hasKey ? 'api' : 'external';
  if (saved === 'external') return 'external';
  if (saved === 'api') return hasKey ? 'api' : 'external';
  return hasKey ? 'api' : 'external';
}

/* --------------------------- Применение --------------------------- */

/** Метаданные жанра из записи импорта (для оверлея). */
export function genreDetailFromEntry(entry: ImportedGenre): GenreDetail {
  const detail: GenreDetail = {};
  if (entry.description.trim()) detail.description = entry.description.trim();
  if (entry.landmarks.length > 0) detail.landmarks = entry.landmarks;
  if (entry.family && entry.family.trim()) detail.family = entry.family.trim();
  return detail;
}

/** Итог применения пачки: сколько записей создано и сколько обновлено. */
interface ApplyBatchResult {
  created: number;
  updated: number;
}

/**
 * Применяет пачку пресетов: совпадение по имени обновляет существующий пресет
 * (по `id`), иначе создаётся новый. `presets` — текущий список из оверлея.
 */
export function applyPresetsBatch(
  items: ImportedPreset[],
  presets: readonly AuthorStylePreset[]
): ApplyBatchResult {
  const result: ApplyBatchResult = { created: 0, updated: 0 };
  if (items.length === 0) return result;

  const store = useLibraryStore.getState();
  const byName = new Map(presets.map(preset => [preset.name, preset.id]));
  const toCreate: ImportedPreset[] = [];

  for (const item of items) {
    const name = item.name.trim();
    if (!name) continue;
    const id = byName.get(name);
    if (id) {
      store.updatePreset(id, {
        name,
        genre: item.genre || undefined,
        style: item.style as StyleOperators,
      });
      result.updated++;
      continue;
    }
    toCreate.push(item);
  }

  if (toCreate.length > 0) {
    const created = store.addPresets(
      toCreate.map(item => ({
        name: item.name.trim(),
        genre: item.genre || undefined,
        style: item.style as StyleOperators,
      }))
    );
    result.created += created.length;
  }

  return result;
}

interface ApplyGenresResult {
  created: number;
  enriched: number;
}

/**
 * Применяет пачку жанров: неизвестные имена становятся своими жанрами вместе с
 * метаданными, известные — обогащаются (`genreDetails`). `knownGenres` — текущий
 * полный список жанров (включая справочник и свои).
 */
export function applyGenresBatch(
  items: ImportedGenre[],
  knownGenres: readonly string[]
): ApplyGenresResult {
  const store = useLibraryStore.getState();
  const known = new Set(knownGenres);
  let created = 0;
  let enriched = 0;

  for (const item of items) {
    const name = canonicalizeGenre(item.name.trim());
    if (!name) continue;
    const detail = genreDetailFromEntry(item);
    if (known.has(name)) {
      store.setGenreDetails(name, detail);
      enriched++;
    } else {
      store.addCustomGenreWithDetails(name, detail);
      known.add(name);
      created++;
    }
  }

  return { created, enriched };
}
