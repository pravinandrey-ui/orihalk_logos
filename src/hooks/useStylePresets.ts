/**
 * Единственная точка чтения стилевых пресетов: встроенные жанровые + оверлей
 * Библиотеки.
 *
 * Встроенный набор неизменяем, правки живут в оверлее. Компоненты не склеивают
 * списки сами — иначе «свои» пресеты появлялись бы в одном селекторе и исчезали
 * в другом.
 */
import { useMemo } from 'react';
import type { AuthorStylePreset } from '../data/schemas';
import { GENRE_STYLE_PRESETS, type GenreStylePreset } from '../data/genreStylePresets';
import { useLibraryStore } from '../stores/useLibraryStore';

interface StylePresetsView {
  /** Встроенные жанровые пресеты (15) — только для чтения. */
  genrePresets: GenreStylePreset[];
  /** Свои пресеты из оверлея Библиотеки. */
  customPresets: AuthorStylePreset[];
  /** Склейка для селектора стиля и мастера: жанровые впереди своих. */
  all: AuthorStylePreset[];
  /** Пресет жанрового набора — для проверки «уже применён». */
  genrePresetForSet: (setId: string) => GenreStylePreset | undefined;
}

export function useStylePresets(): StylePresetsView {
  const customPresets = useLibraryStore(state => state.overlay.stylePresets);

  return useMemo(
    () => ({
      genrePresets: GENRE_STYLE_PRESETS,
      customPresets,
      all: [...GENRE_STYLE_PRESETS, ...customPresets],
      genrePresetForSet: (setId: string) => GENRE_STYLE_PRESETS.find(p => p.setId === setId),
    }),
    [customPresets]
  );
}
