import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  DEFAULT_GENRE_VIEW,
  DEFAULT_PRESET_VIEW,
  readLibraryViews,
  sortGenreRows,
  writeLibraryViews,
} from '../useLibraryViewPrefs';
import type { GenreRow } from '../types';
import { STORAGE_KEYS } from '../../../../utils/storageKeys';
import { stubWebStorage } from '../../../../test/helpers/storage';

/**
 * Сохраняемые представления Библиотеки: поиск/фильтр/сортировка живут в общем
 * слое хранения и переживают перезапуск, но при битой записи список обязан
 * открыться на значениях по умолчанию.
 *
 * Две под-вкладки («Манеры», «Жанры») хранят вид раздельно. Старый документ с
 * ключами `styles` и `authors` читается терпимо — ключи просто игнорируются,
 * миграции нет: каталога авторов больше нет.
 */

let storage: Storage;

beforeEach(() => {
  storage = stubWebStorage().local;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('readLibraryViews / writeLibraryViews', () => {
  it('возвращает значения по умолчанию, когда записи нет', () => {
    const views = readLibraryViews();

    expect(views.genres).toEqual(DEFAULT_GENRE_VIEW);
    expect(views.presets).toEqual(DEFAULT_PRESET_VIEW);
  });

  it('дополняет частичную запись умолчаниями и читает её обратно', () => {
    writeLibraryViews({
      genres: { ...DEFAULT_GENRE_VIEW, filter: 'custom' },
      presets: { ...DEFAULT_PRESET_VIEW, sort: 'genre' },
    });

    expect(storage.getItem(STORAGE_KEYS.libraryViews)).toBeTruthy();

    const views = readLibraryViews();
    expect(views.genres.filter).toBe('custom');
    expect(views.presets.sort).toBe('genre');
    expect(views.presets.query).toBe('');
  });

  it('не падает на битой записи и отдаёт умолчания', () => {
    storage.setItem(STORAGE_KEYS.libraryViews, '{ это не json');

    expect(readLibraryViews().genres).toEqual(DEFAULT_GENRE_VIEW);
  });

  it('не падает на битой записи пресетов', () => {
    storage.setItem(STORAGE_KEYS.libraryViews, JSON.stringify({ presets: 'genre' }));

    expect(readLibraryViews().presets).toEqual(DEFAULT_PRESET_VIEW);
  });

  it('игнорирует старые документы с ключами styles и authors', () => {
    storage.setItem(
      STORAGE_KEYS.libraryViews,
      JSON.stringify({
        styles: { query: 'нуар', filter: 'presets', sort: 'changed' },
        authors: { query: 'Толстой', sort: 'changed' },
      })
    );

    expect(readLibraryViews().presets).toEqual(DEFAULT_PRESET_VIEW);
    expect(readLibraryViews().genres).toEqual(DEFAULT_GENRE_VIEW);
  });

  it('работает и при недоступном хранилище', () => {
    vi.stubGlobal('localStorage', undefined);

    expect(readLibraryViews().genres).toEqual(DEFAULT_GENRE_VIEW);
    expect(() =>
      writeLibraryViews({
        genres: DEFAULT_GENRE_VIEW,
        presets: DEFAULT_PRESET_VIEW,
      })
    ).not.toThrow();
  });
});

describe('sortGenreRows', () => {
  const genres: GenreRow[] = [
    { name: 'Хоррор', custom: false, hidden: false, popular: false, hasDetails: false },
    { name: 'Детектив', custom: false, hidden: false, popular: true, hasDetails: true },
    { name: 'Свой жанр', custom: true, hidden: false, popular: false, hasDetails: true },
  ];

  it('сортирует по имени по умолчанию', () => {
    expect(sortGenreRows(genres, 'name').map(g => g.name)).toEqual([
      'Детектив',
      'Свой жанр',
      'Хоррор',
    ]);
  });

  it('поднимает полку «Популярные» наверх', () => {
    expect(sortGenreRows(genres, 'popular')[0].name).toBe('Детектив');
  });

  it('поднимает обогащённые и свои жанры наверх при сортировке по правкам', () => {
    expect(sortGenreRows(genres, 'changed').map(g => g.name)).toEqual([
      'Свой жанр',
      'Детектив',
      'Хоррор',
    ]);
  });
});
