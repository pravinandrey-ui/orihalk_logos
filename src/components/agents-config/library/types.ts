import type { LibraryOverlay } from '../../../utils/catalogOverlay';

/**
 * Типы строк Библиотеки.
 *
 * Каталога авторов больше нет: единственная сущность с состоянием в оверлее —
 * жанр (свои, скрытые, обогащённые, полка «Популярные»). Манеры (пресеты) живут
 * своей вкладкой со своей формой строки (`presets/presetRows.ts`).
 */

/** Строка списка жанров: состояние тумблера «Популярный», скрытия и обогащения. */
export interface GenreRow {
  name: string;
  custom: boolean;
  hidden: boolean;
  popular: boolean;
  /** У жанра есть правки в оверлее (`genreDetails`) — бейдж «Обогащён». */
  hasDetails: boolean;
}

/**
 * Полный список жанров для Библиотеки: свои и скрытые входят в список.
 * `defaultPopular` — встроенная полка популярных жанров, используемая, пока
 * пользователь не переопределил её целиком (тогда оверлей содержит весь список).
 */
export function buildGenreRows(
  baseGenres: string[],
  overlay: LibraryOverlay,
  defaultPopular: string[]
): GenreRow[] {
  const hasOverride = !!overlay.popularGenres && overlay.popularGenres.length > 0;
  const popular = new Set(hasOverride ? overlay.popularGenres! : defaultPopular);
  const names = Array.from(new Set([...baseGenres, ...overlay.customGenres]));

  return names
    .map(name => ({
      name,
      custom: overlay.customGenres.includes(name),
      hidden: overlay.hiddenGenres.includes(name),
      popular: popular.has(name),
      hasDetails: !!overlay.genreDetails?.[name],
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}
