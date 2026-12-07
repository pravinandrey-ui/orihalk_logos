import { useGenreResolver, type GenreResolver } from '../utils/genreOverlay';

/**
 * Реактивный резолвер эффективной инфы жанра: карточки жанров и промпты видят
 * обогащённые описания/ориентиры из оверлея Библиотеки. При пустом оверлее
 * поведение совпадает с прежним (`getGenreInfo`).
 */
export function useGenreInfo(): GenreResolver {
  return useGenreResolver();
}
