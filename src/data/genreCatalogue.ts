import { CANONICAL_GENRES } from './genreAliases';
import { mergeGenres, resolvePopularGenres, type LibraryOverlay } from '../utils/catalogOverlay';

/**
 * Жанровый справочник приложения без каталога авторов.
 *
 * Источник канонов — `GENRE_ALIASES` (`CANONICAL_GENRES`), а не каталог:
 * каталог удалён, а жанры остались. Свои жанры и скрытия живут в оверлее
 * Библиотеки — единственное место правок пользователя.
 */

/** Все канонические жанры, по алфавиту (без оверлея). */
export function getAllGenres(): string[] {
  return [...CANONICAL_GENRES];
}

/** Эффективный список жанров: справочник + свои − скрытые. */
export function getEffectiveGenres(overlay: LibraryOverlay): string[] {
  return mergeGenres(getAllGenres(), overlay);
}

/**
 * Популярные жанры для быстрого выбора (первая «полка» чипов). Все они есть в
 * `GENRE_REFERENCE`, иначе чип был бы «мёртвым» — это держит
 * `genreCatalogue.test.ts`.
 */
export const POPULAR_GENRES: string[] = [
  'Детектив',
  'Триллер',
  'Мистика',
  'Магический реализм',
  'Научная фантастика',
  'Космоопера',
  'Антиутопия',
  'Хоррор',
  'Эпическое фэнтези',
  'Романтическое фэнтези',
  'Городское фэнтези',
  'Исторический роман',
  'ЛитRPG',
  'Ромэнтези',
  'Тёмная академия',
];

/** «Популярная» полка с учётом оверлея Библиотеки (тумблер «Популярный»). */
export function getPopularGenres(overlay: LibraryOverlay): string[] {
  return resolvePopularGenres(POPULAR_GENRES, overlay);
}
