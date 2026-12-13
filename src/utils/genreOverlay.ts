import { useMemo } from 'react';
import { getGenreInfo, type GenreReferenceEntry } from '../data/genreReference';
import { getLibraryOverlay, useLibraryStore } from '../stores/useLibraryStore';
import type { LibraryOverlay } from './catalogOverlay';

/**
 * Эффективная информация о жанре: справочник жанров + локальный оверлей
 * Библиотеки (`genreDetails`).
 *
 * Резолвер вынесен в отдельный модуль, чтобы разорвать цикл импортов:
 * `useLibraryStore` тянет справочник жанров, поэтому `styleInstruction` не может
 * импортировать этот файл — он получает резолвер параметром.
 */
export type GenreResolver = (name: string) => GenreReferenceEntry | null;

/**
 * Сливает справочную запись жанра с оверлеем. Поля оверлея имеют приоритет;
 * неизвестный жанр без метаданных возвращает `null` (поведение как раньше).
 * Свой жанр с метаданными получает синтетическую запись с `source: 'custom'`.
 */
export function mergeGenreInfo(
  name: string,
  overlay: LibraryOverlay
): GenreReferenceEntry | null {
  const base = getGenreInfo(name);
  const detail = overlay.genreDetails?.[name];
  if (!base && !detail) return null;
  if (!detail) return base;

  return {
    name: base?.name ?? name,
    description: detail.description ?? base?.description ?? '',
    landmarks: detail.landmarks ?? base?.landmarks ?? [],
    family: detail.family ?? base?.family ?? 'Прочее',
    aliases: base?.aliases ?? [],
    source: base ? base.source : 'custom',
  };
}

/** Резолвер эффективной инфы жанра по оверлею (для чистого и React-кода). */
export function buildGenreResolver(overlay: LibraryOverlay): GenreResolver {
  return (name: string) => mergeGenreInfo(name, overlay);
}

/** Эффективная инфа жанра по текущему оверлею (не-React путь). */
export function getEffectiveGenreInfo(name: string): GenreReferenceEntry | null {
  return mergeGenreInfo(name, getLibraryOverlay());
}

/** `true`, если у жанра есть правки в оверлее (свои метаданные или обогащение). */
export function hasGenreDetails(name: string, overlay: LibraryOverlay): boolean {
  return !!overlay.genreDetails?.[name];
}

/**
 * Реактивный резолвер эффективной инфы жанра — для компонентов. Ссылка
 * стабильна между рендерами при неизменном оверлее, поэтому годится в
 * зависимостях `useMemo`/`useEffect` вызывающего кода.
 */
export function useGenreResolver(): GenreResolver {
  const overlay = useLibraryStore(state => state.overlay);
  return useMemo(() => buildGenreResolver(overlay), [overlay]);
}
