import { canonicalizeGenres } from '../data/genreAliases';
import type { AuthorStylePreset, AuthorStyleProfile } from '../data/schemas';

/**
 * Локальный оверлей Библиотеки: свои жанры, скрытия, популярная полка, пресеты
 * манер и обогащение сведений о жанрах.
 *
 * Каталога авторов больше нет, поэтому в оверлее нет ни своих авторов, ни
 * override'ов, ни скрытий авторов. Ключи старого сохранения (`customAuthors`,
 * `authorOverrides`, `hiddenAuthors`) осознанно не читаются:
 * `normalizeOverlay` собирает объект заново, поэтому миграция не нужна.
 */
export interface LibraryOverlay {
  /** Свои жанры (нормализуются через GENRE_ALIASES). */
  customGenres: string[];
  /** Скрытые жанры. */
  hiddenGenres: string[];
  /** Переопределение «популярной» полки; `null` — использовать встроенный список. */
  popularGenres: string[] | null;
  /** Переиспользуемые стилевые пресеты — единственный носитель манеры. */
  stylePresets: AuthorStylePreset[];
  /**
   * Дополнительные сведения о жанрах поверх справочника: свои жанры и
   * обогащение встроенных (описание, ориентиры, семейство). Ключ — канонический
   * жанр. Согласованность со списком жанров обеспечивает резолвер
   * (`src/utils/genreOverlay.ts`).
   */
  genreDetails: Record<string, GenreDetail>;
}

/** Метаданные своего/обогащённого жанра в оверлее Библиотеки. */
export interface GenreDetail {
  description?: string;
  landmarks?: string[];
  family?: string;
}

export const EMPTY_OVERLAY: LibraryOverlay = {
  customGenres: [],
  hiddenGenres: [],
  popularGenres: null,
  stylePresets: [],
  genreDetails: {},
};

/**
 * Достраивает оверлей до полной формы: каждый отсутствующий ключ получает
 * значение из `EMPTY_OVERLAY`, данные пользователя побеждают.
 *
 * Нужен на гидратации: `zustand/persist` пропускает `migrate`, когда сохранённой
 * версии нет или она совпадает с текущей. Функция идемпотентна, всегда отдаёт
 * свежие объекты-контейнеры и **выбрасывает** author-ключи старого сохранения —
 * это и есть «удаление без миграции».
 */
export function normalizeOverlay(
  overlay: Partial<LibraryOverlay> | null | undefined
): LibraryOverlay {
  const source = overlay ?? {};
  return {
    customGenres: source.customGenres ?? [],
    hiddenGenres: source.hiddenGenres ?? [],
    popularGenres: source.popularGenres ?? null,
    stylePresets: source.stylePresets ?? [],
    genreDetails: source.genreDetails ?? {},
  };
}

/** Объединяет базовые жанры со своими и вычитает скрытые. */
export function mergeGenres(baseGenres: string[], overlay: LibraryOverlay): string[] {
  const hidden = new Set(overlay.hiddenGenres);
  return canonicalizeGenres([...baseGenres, ...overlay.customGenres])
    .filter(genre => !hidden.has(genre))
    .sort((a, b) => a.localeCompare(b, 'ru'));
}

/** Итоговая «популярная» полка жанров: оверлей переопределяет встроенный список. */
export function resolvePopularGenres(defaults: string[], overlay: LibraryOverlay): string[] {
  const hidden = new Set(overlay.hiddenGenres);
  // `null`/`undefined` — переопределения нет (берём дефолты); пустой массив —
  // осознанно пустая полка, и подменять её дефолтами нельзя.
  const source = overlay.popularGenres != null ? overlay.popularGenres : defaults;
  return source.filter(genre => !hidden.has(genre));
}

/**
 * Синтетический профиль из пресета — пресет применяется к книге как манера.
 *
 * Принимает только то, что действительно читает (`name`, `genre`, `style`):
 * пресет, разобранный из ответа модели, приходит без `id`. Состав профиля живёт
 * **здесь** один раз.
 */
export function syntheticProfileFromPreset(
  preset: Pick<AuthorStylePreset, 'name' | 'genre' | 'style'>,
  rank = 1000
): AuthorStyleProfile {
  return {
    rank,
    name: preset.name,
    genres: {
      primary: preset.genre?.trim() || 'Пресет',
      market: [],
      techniques: [],
    },
    style: preset.style,
    notable_works: [],
  };
}
