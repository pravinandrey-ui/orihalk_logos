import type { AuthorStylePreset } from '../../../../data/schemas';
import type { GenreStylePreset } from '../../../../data/genreStylePresets';

/**
 * Список под-вкладки «Пресеты»: **встроенные жанровые** (только чтение) и
 * **свои** из оверлея Библиотеки — в одном порядке и одним языком карточки.
 *
 * Почему склейка живёт отдельной чистой функцией, а не в компоненте: правил два
 * (что видно и в каком порядке), и оба проверяются unit-тестом. Вкладка остаётся
 * про разметку и действия.
 */

export type PresetRow =
  | { kind: 'genre'; preset: GenreStylePreset }
  | { kind: 'custom'; preset: AuthorStylePreset };

/**
 * `genreFirst` — вид по умолчанию: каталог жанровых пресетов всегда непуст, и
 * вкладка не открывается пустой. Старые сохранённые значения (`name`, `genre`)
 * остаются валидными — настройка вида не мигрирует.
 */
export type PresetSort = 'genreFirst' | 'name' | 'genre';

/** Склейка двух источников без потерь: жанровые впереди своих. */
export function buildPresetRows(
  genrePresets: GenreStylePreset[],
  customPresets: AuthorStylePreset[]
): PresetRow[] {
  return [
    ...genrePresets.map(preset => ({ kind: 'genre' as const, preset })),
    ...customPresets.map(preset => ({ kind: 'custom' as const, preset })),
  ];
}

/** Что ищем: имя, жанр и все операторы, включая антипаттерны и образец. */
function searchText(row: PresetRow): string {
  const { preset } = row;
  return [
    preset.name,
    preset.genre ?? '',
    preset.style.syntax,
    preset.style.lexicon,
    preset.style.metaphor,
    preset.style.pov,
    preset.style.tonality,
    preset.style.tempo,
    preset.style.sampleQuote ?? '',
    ...preset.style.antiPatterns,
  ]
    .join(' ')
    .toLowerCase();
}

/** Фильтр по поисковому запросу — общий для обоих видов карточек. */
export function filterPresetRows(rows: PresetRow[], query: string): PresetRow[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return rows;
  return rows.filter(row => searchText(row).includes(needle));
}

/** Сортировка списка: жанровые первыми, по имени или по жанру. */
export function sortPresetRows(rows: PresetRow[], sort: PresetSort): PresetRow[] {
  const copy = [...rows];
  const byName = (a: PresetRow, b: PresetRow) =>
    a.preset.name.localeCompare(b.preset.name, 'ru');
  switch (sort) {
    case 'genre':
      return copy.sort((a, b) => {
        const diff = (a.preset.genre ?? 'ЯЯЯ').localeCompare(b.preset.genre ?? 'ЯЯЯ', 'ru');
        return diff !== 0 ? diff : byName(a, b);
      });
    case 'name':
      return copy.sort(byName);
    case 'genreFirst':
    default:
      // Жанровые — каталог, свои — правки автора: каталог идёт первым, и внутри
      // каждой группы порядок по имени, иначе список прыгает от правки.
      return copy.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'genre' ? -1 : 1;
        return byName(a, b);
      });
  }
}
