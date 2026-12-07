import { pluralize } from './pluralize';
import { stripEditorMarkup } from './editorMarkup';

/**
 * Счётчики объёма текста: слова, знаки с пробелами и авторские листы.
 *
 * Знаки считаются по `content.length` — с пробелами, как принято в издательской
 * практике. Авторский лист — 40 000 знаков с пробелами (≈ 22–24 страницы).
 * Маркеры авторской разметки (`*…*`, `**…**`, `__…__`, `> `, `[[…]]`) в объём
 * не входят: цифры не должны врать из-за форматирования, а снимает их один
 * `stripEditorMarkup` — для всех счётчиков книги сразу.
 * Формат детерминированный (без `Intl`), чтобы тесты не зависели от ICU и от
 * неразрывных пробелов в выводе.
 */

/** Знаков с пробелами в одном авторском листе. */
export const AUTHOR_SHEET_CHARS = 40_000;

/**
 * Знаков с пробелами на одно слово русской прозы — для оценки объёма **до**
 * текста.
 *
 * Авторский лист считается в знаках с пробелами, а объём книги задаётся в словах,
 * поэтому нужен один коэффициент перевода. 6,2 = средняя длина русского слова
 * (≈ 5,2 знака) + пробел. Значение не выдумано отдельно от счётчиков: счёт
 * написанного по-прежнему идёт по `content.length` (`countVolume`), а здесь
 * только прогноз по плановому объёму — он и подписывается «≈».
 */
export const CHARS_PER_WORD = 6.2;

/** Прогноз знаков с пробелами по числу слов: `1200` → `7440`. */
export function estimateCharacters(words: number): number {
  const value = Number.isFinite(words) ? Math.max(0, words) : 0;
  return Math.round(value * CHARS_PER_WORD);
}

export type CounterFormat = 'words' | 'charsWithSpaces' | 'authorSheets';

/** Канонический порядок показа: слова → знаки → а.л. */
export const COUNTER_FORMATS: readonly CounterFormat[] = [
  'words',
  'charsWithSpaces',
  'authorSheets',
];

export const COUNTER_FORMAT_LABELS: Record<CounterFormat, string> = {
  words: 'Слова',
  charsWithSpaces: 'Символы с пробелами',
  authorSheets: 'Авторские листы (40 000 знаков)',
};

/** Слова — обязательный счётчик, его нельзя выключить. */
export const DEFAULT_COUNTER_FORMATS: CounterFormat[] = ['words'];

export interface Volume {
  /** Слов в тексте. */
  words: number;
  /** Знаков с пробелами. */
  chars: number;
}

/** Объём произвольного текста — по тексту без маркеров разметки. */
export function countVolume(text: string | null | undefined): Volume {
  const value = stripEditorMarkup(text);
  const trimmed = value.trim();
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
  return { words, chars: value.length };
}

/**
 * Кэш объёма по **идентичности объекта главы**: дерево глав и аналитика зовут
 * `chapterVolume` на каждый рендер, а `stripEditorMarkup` по всему тексту —
 * самая дорогая часть счётчика. Стор обновляет книгу иммутабельно, поэтому
 * изменившаяся глава — новый объект; неизменившиеся попадают в кэш. Значение
 * всё равно выводится из главы, второго источника истины нет.
 */
const chapterVolumeCache = new WeakMap<object, Volume>();

/** Объём одной главы: считаем по тексту, слово-счётчик берём из сохранённого. */
export function chapterVolume(chapter: {
  content?: string;
  wordCount?: number;
}): Volume {
  const cached = chapterVolumeCache.get(chapter);
  if (cached) return cached;
  const volume = countVolume(chapter.content);
  const result: Volume = {
    words: volume.words || chapter.wordCount || 0,
    chars: volume.chars,
  };
  chapterVolumeCache.set(chapter, result);
  return result;
}

/** Суммарный объём книги. */
export function bookVolume(
  chapters: ReadonlyArray<{ content?: string; wordCount?: number }>
): Volume {
  return chapters.reduce<Volume>(
    (sum, chapter) => {
      const volume = chapterVolume(chapter);
      return { words: sum.words + volume.words, chars: sum.chars + volume.chars };
    },
    { words: 0, chars: 0 }
  );
}

/** `1234` → `1 234` (детерминированно, без `Intl`). */
export function formatGrouped(value: number): string {
  const rounded = Math.round(Number.isFinite(value) ? value : 0);
  return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** Знаки → авторские листы с двумя знаками: `7 210` → `0,18`. */
export function formatAuthorSheets(chars: number): string {
  const sheets = (Number.isFinite(chars) ? chars : 0) / AUTHOR_SHEET_CHARS;
  const fixed = (Math.round(sheets * 100) / 100).toFixed(2);
  return fixed.replace('.', ',');
}

/** Слова с согласованной формой: `1 234 слова`. */
function formatWords(words: number): string {
  return `${formatGrouped(words)} ${pluralize(words, ['слово', 'слова', 'слов'])}`;
}

/** Знаки с согласованной формой: `7 210 знаков`. */
function formatChars(chars: number): string {
  return `${formatGrouped(chars)} ${pluralize(chars, ['знак', 'знака', 'знаков'])}`;
}

/** Приводит набор счётчиков к каноническому виду: слова всегда включены. */
export function normalizeCounterFormats(
  formats: ReadonlyArray<CounterFormat> | null | undefined
): CounterFormat[] {
  const chosen = new Set<CounterFormat>(formats ?? []);
  chosen.add('words');
  return COUNTER_FORMATS.filter(format => chosen.has(format));
}

/**
 * Строка объёма в выбранной пользователем комбинации:
 * `1 234 слова · 7 210 знаков · 0,18 а.л.`.
 */
export function formatVolume(
  volume: Volume,
  formats: ReadonlyArray<CounterFormat> = DEFAULT_COUNTER_FORMATS
): string {
  const parts: string[] = [];
  for (const format of normalizeCounterFormats(formats)) {
    if (format === 'words') parts.push(formatWords(volume.words));
    if (format === 'charsWithSpaces') parts.push(formatChars(volume.chars));
    if (format === 'authorSheets') parts.push(`${formatAuthorSheets(volume.chars)} а.л.`);
  }
  return parts.join(' · ');
}

/**
 * Объём по метаданным индекса книг. `totalChars` появился позже `totalWords`:
 * у записей без него знаки и а.л. не показываем, а не врём нулями.
 */
export function formatMetadataVolume(
  meta: { totalWords?: number; totalChars?: number },
  formats: ReadonlyArray<CounterFormat> = DEFAULT_COUNTER_FORMATS
): string {
  const hasChars = typeof meta.totalChars === 'number' && Number.isFinite(meta.totalChars);
  const allowed = normalizeCounterFormats(formats).filter(
    format => hasChars || format === 'words'
  );
  return formatVolume(
    { words: meta.totalWords ?? 0, chars: hasChars ? meta.totalChars! : 0 },
    allowed
  );
}
