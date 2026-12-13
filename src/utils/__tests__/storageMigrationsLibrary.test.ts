import { beforeEach, describe, it, expect } from 'vitest';
import { migrateLibrary } from '../storageMigrations';
import { asRecord, readPath } from '../jsonValue';
import { silenceGenreWarnings } from '../../test/silenceGenreWarnings';

// «Ситком в космосе» — специально неизвестный ярлык: миграция обязана сохранить
// его как есть. Предупреждение об этом проверяется в `genreAliases.test.ts`.
beforeEach(() => {
  silenceGenreWarnings();
});

/** Оверлей после миграции — запись, чтобы читать поля без `any`. */
function migrateOverlay(data: unknown): Record<string, unknown> {
  return asRecord(migrateLibrary(data).overlay) ?? {};
}

describe('library overlay migration (v1 -> v3)', () => {
  it('fills missing fields when the overlay is absent', () => {
    const overlay = migrateOverlay(undefined);
    expect(overlay).toEqual({
      customGenres: [],
      hiddenGenres: [],
      popularGenres: null,
      stylePresets: [],
      genreDetails: {},
    });
  });

  it('adds empty genreDetails to an overlay that predates v3', () => {
    const overlay = migrateOverlay({
      overlay: {
        customGenres: ['Космоопера'],
        hiddenGenres: [],
        popularGenres: null,
        stylePresets: [],
      },
    });
    expect(overlay.genreDetails).toEqual({});
  });

  it('keeps v3 genre details, canonicalizes keys and drops empty entries', () => {
    const overlay = migrateOverlay({
      overlay: {
        genreDetails: {
          'Попаданцы / Альтернативная история': {
            description: '  Описание жанра  ',
            landmarks: [' Эталон ', ''],
            family: ' Прочее ',
          },
          Хоррор: {},
          '': { description: 'без имени' },
        },
      },
    });

    expect(overlay.genreDetails).toEqual({
      'Альтернативная история': {
        description: 'Описание жанра',
        landmarks: ['Эталон'],
        family: 'Прочее',
      },
    });
  });

  it('canonicalizes overlay genres and drops author keys of an old save', () => {
    const overlay = migrateOverlay({
      overlay: {
        customGenres: ['Космическая опера', 'Ситком в космосе'],
        hiddenGenres: ['Ужасы / Мистика'],
        popularGenres: ['Попаданцы / Альтернативная история'],
        // Ключи каталога авторов: миграция их не переносит — каталога больше нет.
        customAuthors: [{ name: 'Свой автор', genres: { primary: 'Космическая опера' } }],
        authorOverrides: { 'Лев Толстой': { name: 'Лев Толстой' } },
        hiddenAuthors: ['Лев Толстой'],
        stylePresets: [{ id: 'p1', name: 'Пресет', genre: 'Космическая опера' }],
      },
    });

    expect(overlay.customGenres).toEqual(['Космоопера', 'Ситком в космосе']);
    expect(overlay.hiddenGenres).toEqual(['Хоррор']);
    expect(overlay.popularGenres).toEqual(['Альтернативная история']);
    expect(Object.keys(overlay)).not.toContain('customAuthors');
    expect(Object.keys(overlay)).not.toContain('authorOverrides');
    expect(Object.keys(overlay)).not.toContain('hiddenAuthors');
    expect(readPath(overlay, ['stylePresets', 0, 'genre'])).toBe('Космоопера');
  });

  it('leaves already canonical values alone', () => {
    const overlay = migrateOverlay({
      overlay: { customGenres: ['Космоопера'], hiddenGenres: [], popularGenres: ['Космоопера'] },
    });
    expect(overlay.customGenres).toEqual(['Космоопера']);
    expect(overlay.popularGenres).toEqual(['Космоопера']);
  });
});
