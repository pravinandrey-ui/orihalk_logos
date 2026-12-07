/**
 * Правила списка манер — чистая функция без React.
 *
 * Порядок один и он же единственный: пресеты, парные выбранным жанрам, сверху;
 * затем остальные жанровые; затем свои из Библиотеки. Авторов в списке больше
 * нет — каталог удалён, манеру несёт только пресет.
 *
 * Модель проверяема без DOM: порядок, поиск и пометка применённой манеры.
 */
import type { AuthorStylePreset } from '../../data/schemas';
import { getStyleSummary } from '../../data/styleInstruction';
import { syntheticProfileFromPreset } from '../../utils/catalogOverlay';

export type MannerSource = 'genre' | 'custom';

export interface MannerRow {
  preset: AuthorStylePreset;
  source: MannerSource;
  /** Манера уже стоит у книги. */
  applied: boolean;
  /** Жанровый пресет парный выбранным жанрам книги. */
  paired: boolean;
  /** Одна строка выдержки: тональность + темп. */
  hint: string;
}

export interface MannerListInput {
  /** Встроенные жанровые пресеты (15) — только чтение. */
  genrePresets: AuthorStylePreset[];
  /** Свои пресеты из оверлея Библиотеки. */
  customPresets: AuthorStylePreset[];
  /** Жанры книги: парные пресеты поднимаются наверх. */
  selectedGenres: string[];
  /** Имя текущей манеры книги. */
  currentName?: string | null;
  /** Запрос поиска: имя, жанр, операторы. */
  query?: string;
}

export interface MannerListResult {
  rows: MannerRow[];
  total: number;
  /** Поиск что-то отфильтровал. */
  filtered: boolean;
}

/** Текст, по которому ищется манера: имя, жанр, операторы. */
export function mannerHaystack(preset: AuthorStylePreset): string {
  const style = preset.style;
  return [
    preset.name,
    preset.genre ?? '',
    style.tonality,
    style.tempo,
    style.syntax,
    style.lexicon,
  ]
    .join(' ')
    .toLowerCase();
}

/** Одна строка выдержки строки списка. */
export function mannerHint(preset: AuthorStylePreset): string {
  return getStyleSummary(syntheticProfileFromPreset(preset));
}

/** Бейдж строки: применённая манера важнее происхождения. */
export function mannerBadge(row: MannerRow): 'Применена' | 'Жанровая' | 'Своя' {
  if (row.applied) return 'Применена';
  return row.source === 'genre' ? 'Жанровая' : 'Своя';
}

/**
 * Устойчивый порядок: парные жанрам → остальные жанровые → свои.
 * Внутри группы исходный порядок реестра/оверлея сохраняется.
 */
export function buildMannerList({
  genrePresets,
  customPresets,
  selectedGenres,
  currentName,
  query = '',
}: MannerListInput): MannerListResult {
  const genres = new Set(selectedGenres);
  const search = query.trim().toLowerCase();
  const current = (currentName ?? '').trim();

  const toRow = (preset: AuthorStylePreset, source: MannerSource): MannerRow => ({
    preset,
    source,
    applied: !!current && preset.name === current,
    paired: !!preset.genre && genres.has(preset.genre),
    hint: mannerHint(preset),
  });

  const genreRows = genrePresets.map(preset => toRow(preset, 'genre'));
  const customRows = customPresets.map(preset => toRow(preset, 'custom'));

  const ordered = [
    ...genreRows.filter(row => row.paired),
    ...genreRows.filter(row => !row.paired),
    ...customRows,
  ];

  const rows = search
    ? ordered.filter(row => mannerHaystack(row.preset).includes(search))
    : ordered;

  return { rows, total: ordered.length, filtered: rows.length !== ordered.length };
}
