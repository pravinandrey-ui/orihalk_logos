import { describe, it, expect } from 'vitest';
import { EMPTY_OVERLAY, normalizeOverlay, type LibraryOverlay } from '../catalogOverlay';

describe('normalizeOverlay', () => {
  it('достраивает отсутствующий оверлей до полной формы', () => {
    expect(normalizeOverlay(undefined)).toEqual(EMPTY_OVERLAY);
  });

  it('обрабатывает null и пустой объект одинаково', () => {
    expect(normalizeOverlay(null)).toEqual(EMPTY_OVERLAY);
    expect(normalizeOverlay({})).toEqual(EMPTY_OVERLAY);
  });

  it('заполняет только отсутствующий genreDetails — ключ, который ронял мастер', () => {
    const partial: Partial<LibraryOverlay> = {
      customGenres: ['Космоопера'],
      hiddenGenres: [],
      popularGenres: null,
      stylePresets: [],
    };

    expect(normalizeOverlay(partial).genreDetails).toEqual({});
    expect(normalizeOverlay(partial).customGenres).toEqual(['Космоопера']);
  });

  it('сохраняет данные пользователя как есть', () => {
    const overlay: LibraryOverlay = {
      customGenres: ['Космоопера'],
      hiddenGenres: ['Хоррор'],
      popularGenres: ['Детектив'],
      stylePresets: [],
      genreDetails: { Детектив: { description: 'Расследование' } },
    };

    expect(normalizeOverlay(overlay)).toEqual(overlay);
  });

  it('возвращает свежие контейнеры, а не общий EMPTY_OVERLAY', () => {
    const result = normalizeOverlay({});

    expect(result).not.toBe(EMPTY_OVERLAY);
    expect(result.genreDetails).not.toBe(EMPTY_OVERLAY.genreDetails);
    expect(result.customGenres).not.toBe(EMPTY_OVERLAY.customGenres);
    expect(result.stylePresets).not.toBe(EMPTY_OVERLAY.stylePresets);
  });

  it('идемпотентна', () => {
    const once = normalizeOverlay({ genreDetails: { Нуар: { description: 'X' } } });
    expect(normalizeOverlay(once)).toEqual(once);
  });

  it('выбрасывает author-ключи старого сохранения (каталога больше нет)', () => {
    const legacy = {
      customAuthors: [{ name: 'Свой автор' }],
      authorOverrides: { 'Лев Толстой': { name: 'Лев Толстой' } },
      hiddenAuthors: ['Лев Толстой'],
      customGenres: ['Космоопера'],
    } as unknown as Partial<LibraryOverlay>;

    const result = normalizeOverlay(legacy);
    expect(result).toEqual({ ...EMPTY_OVERLAY, customGenres: ['Космоопера'] });
    expect(Object.keys(result)).not.toContain('customAuthors');
    expect(Object.keys(result)).not.toContain('authorOverrides');
    expect(Object.keys(result)).not.toContain('hiddenAuthors');
  });
});
