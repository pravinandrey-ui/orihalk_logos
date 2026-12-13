import { useCallback, useEffect, useRef, useState } from 'react';
import { getString, setString } from '../../../utils/localStore';
import { STORAGE_KEYS } from '../../../utils/storageKeys';
import type { GenreRow } from './types';

/**
 * Сохраняемые представления Библиотеки (пер-вкладка).
 *
 * Вид = поиск + фильтр + сортировка. Хранится одним JSON-документом в общем слое
 * хранения (`localStore` → IndexedDB), поэтому переживает перезапуск и не
 * смешивается с данными Библиотеки: это настройка интерфейса, а не правка оверлея.
 */

import type { PresetSort } from './presets/presetRows';

export type GenreSort = 'name' | 'popular' | 'changed';
/**
 * Сортировка пресетов объявлена рядом со склейкой списка
 * (`presets/presetRows.ts`): жанровые манеры и свои — один список, поэтому и
 * порядок у них один. «По правкам» ушла вместе с чипсом «Только изменённые» —
 * свои пресеты все «изменённые», сортировать по этому признаку нечего.
 */
export type { PresetSort };

interface GenreView {
  query: string;
  /** Фильтр по состоянию: все / популярные / свои / скрытые. */
  filter: 'all' | 'popular' | 'custom' | 'hidden';
  sort: GenreSort;
  /** Только обогащённые или скрытые жанры. */
  onlyChanged: boolean;
}

export interface PresetView {
  query: string;
  sort: PresetSort;
}

/**
 * Представления двух под-вкладок. Ключ `authors` из старого документа
 * (под-вкладка «Авторские стили») просто игнорируется: каталога авторов нет, а
 * ключ хранения `libraryViews` ради этого не меняется — иначе понадобилась бы
 * миграция настройки интерфейса.
 */
interface LibraryViews {
  genres: GenreView;
  presets: PresetView;
  /** Момент записи: по нему выбирается более свежий из двух хранилищ. */
  savedAt?: number;
}

export const DEFAULT_GENRE_VIEW: GenreView = {
  query: '',
  filter: 'all',
  sort: 'name',
  onlyChanged: false,
};

export const DEFAULT_PRESET_VIEW: PresetView = {
  query: '',
  // Жанровые манеры есть всегда: вкладка не открывается пустой, а свои
  // пользователь видит ниже — в той же вкладке, но отдельной полкой.
  sort: 'genreFirst',
};

const DEFAULT_LIBRARY_VIEWS: LibraryViews = {
  genres: DEFAULT_GENRE_VIEW,
  presets: DEFAULT_PRESET_VIEW,
};

/** Слияние сохранённого фрагмента с умолчаниями; не-объект игнорируется. */
function mergeView<T>(defaults: T, stored: unknown): T {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return { ...defaults };
  return { ...defaults, ...(stored as Partial<T>) };
}

/** Разбор сырого JSON: `null` — битый/чужой документ. */
function parseViews(raw: string | null): Partial<LibraryViews> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Partial<LibraryViews>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Более свежий источник: `localStorage` (синхронная страховка от мгновенной
 * перезагрузки) или общий слой. Сравниваем `savedAt`, а не «кто первый»: при
 * переполнении localStorage запись туда могла не пройти, и старый документ не
 * должен затирать новый из драйвера.
 */
function readRawViews(): Partial<LibraryViews> | null {
  let direct: string | null = null;
  try {
    direct = localStorage.getItem(STORAGE_KEYS.libraryViews);
  } catch {
    /* приватный режим — читаем через общий слой */
  }
  const cached = getString(STORAGE_KEYS.libraryViews);
  const directViews = parseViews(direct);
  const cachedViews = parseViews(cached);
  if (directViews && cachedViews) {
    const directAt = typeof directViews.savedAt === 'number' ? directViews.savedAt : -1;
    const cachedAt = typeof cachedViews.savedAt === 'number' ? cachedViews.savedAt : -1;
    return directAt > cachedAt ? directViews : cachedViews;
  }
  return cachedViews ?? directViews;
}

/** Чтение представлений: битый/чужой JSON не ломает список — берём умолчания. */
export function readLibraryViews(): LibraryViews {
  const stored = readRawViews();
  if (!stored) return { ...DEFAULT_LIBRARY_VIEWS };
  return {
    genres: mergeView(DEFAULT_GENRE_VIEW, stored.genres),
    presets: mergeView(DEFAULT_PRESET_VIEW, stored.presets),
  };
}

export function writeLibraryViews(views: LibraryViews): void {
  const value = JSON.stringify({ ...views, savedAt: Date.now() });
  // Синхронная запись — страховка от мгновенной перезагрузки; общий слой
  // обновляет кэш и отложенно пишет драйвер, чтобы значение видело остальное
  // приложение и бэкап.
  try {
    localStorage.setItem(STORAGE_KEYS.libraryViews, value);
  } catch {
    /* приватный режим — останется путь через общий слой */
  }
  setString(STORAGE_KEYS.libraryViews, value);
}

/** Сортировка строк жанров по выбранному виду. */
export function sortGenreRows(rows: GenreRow[], sort: GenreSort): GenreRow[] {
  const copy = [...rows];
  switch (sort) {
    case 'popular':
      return copy.sort((a, b) => {
        if (a.popular !== b.popular) return a.popular ? -1 : 1;
        return a.name.localeCompare(b.name, 'ru');
      });
    case 'changed':
      return copy.sort((a, b) => {
        const weight = (row: GenreRow) =>
          (row.custom ? 0 : row.hasDetails ? 1 : 2) + (row.hidden ? 0.5 : 0);
        const diff = weight(a) - weight(b);
        return diff !== 0 ? diff : a.name.localeCompare(b.name, 'ru');
      });
    case 'name':
    default:
      return copy.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }
}

type ViewKey = 'genres' | 'presets';

function useStoredView<T>(key: ViewKey, defaults: T): [T, (patch: Partial<T>) => void] {
  const [view, setView] = useState<T>(() => ({ ...defaults, ...readLibraryViews()[key] }) as T);
  // Первый рендер уже прочитан из хранилища — обратно его не пишем.
  const firstRenderRef = useRef(true);

  const update = useCallback((patch: Partial<T>) => {
    setView(prev => ({ ...prev, ...patch }));
  }, []);

  // Запись — эффект, а не updater `setView`: updater может выполниться дважды
  // или быть отброшен React, и побочная запись в хранилище стала бы непредсказуемой.
  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    const all = readLibraryViews();
    writeLibraryViews({ ...all, [key]: view });
  }, [key, view]);

  return [view, update];
}

/** Представление вкладки «Жанры» с сохранением в хранилище. */
export function useGenreViewPrefs(): [GenreView, (patch: Partial<GenreView>) => void] {
  return useStoredView<GenreView>('genres', DEFAULT_GENRE_VIEW);
}

/** Представление вкладки «Манеры» с сохранением в хранилище. */
export function usePresetViewPrefs(): [PresetView, (patch: Partial<PresetView>) => void] {
  return useStoredView<PresetView>('presets', DEFAULT_PRESET_VIEW);
}
