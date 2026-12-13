import { describe, it, expect } from 'vitest';
import {
  GENRE_REFERENCE,
  getGenreFamilies,
  getGenreInfo,
  getGenresByFamily,
} from '../genreReference';
import {
  CANONICAL_GENRES,
  GENRE_GROUPS,
  isCatalogOnly,
  isCsvOnly,
} from '../genreAliases';

describe('GENRE_REFERENCE', () => {
  it('has exactly one entry per canonical genre (CSV rows merged into canons)', () => {
    expect(Object.keys(GENRE_REFERENCE).length).toBe(CANONICAL_GENRES.length);
    for (const genre of CANONICAL_GENRES) {
      expect(GENRE_REFERENCE[genre]).toBeDefined();
    }
  });

  it('gives every CSV-derived entry a description and landmark list', () => {
    const csvEntries = Object.values(GENRE_REFERENCE).filter(entry => entry.source === 'csv');
    expect(csvEntries.length).toBeGreaterThan(50);
    for (const entry of csvEntries) {
      expect(entry.description.length).toBeGreaterThan(0);
      expect(entry.landmarks.length).toBeGreaterThan(0);
    }
  });

  it('never ships an empty card — catalog-only canons included', () => {
    // Справочник больше нельзя перегенерировать (CSV-онтология утрачена), поэтому
    // каталог-онли записи поддерживаются вручную: у каждой обязаны быть описание и
    // ориентиры, иначе карточка жанра в Библиотеке и в промпте будет пустой.
    for (const genre of CANONICAL_GENRES) {
      const entry = GENRE_REFERENCE[genre];
      expect(entry.description.trim().length).toBeGreaterThan(0);
      expect(entry.landmarks.length).toBeGreaterThan(0);
    }
    expect(GENRE_REFERENCE['ЛитRPG'].source).toBe('catalog');
    expect(GENRE_REFERENCE['Космоопера'].source).toBe('csv');
  });

  it('covers the catalog-only canon added with the last author update', () => {
    const entry = getGenreInfo('Эротическое фэнтези')!;
    expect(entry).not.toBeNull();
    expect(entry.source).toBe('catalog');
    expect(entry.family).toBe('Любовный роман');
    expect(entry.description.length).toBeGreaterThan(0);
    expect(entry.landmarks.length).toBeGreaterThanOrEqual(2);
  });

  /**
   * Происхождение канона — одно слово в двух местах: справочник говорит, откуда
   * запись (`source`), таблица алиасов — какой канон «платформенный»
   * (`CATALOG_ONLY_GENRES`). Разъехались — UI пометит канон CSV-шным, а пикер
   * будет считать его своим.
   */
  it('происхождение канона совпадает в справочнике и в таблице алиасов', () => {
    const mismatched = CANONICAL_GENRES.filter(genre => {
      const source = GENRE_REFERENCE[genre]?.source;
      if (source === 'catalog') return !isCatalogOnly(genre);
      if (source === 'csv') return !isCsvOnly(genre);
      return false;
    });
    expect(mismatched).toEqual([]);
  });

  it('assigns a family that exists in GENRE_GROUPS', () => {
    for (const entry of Object.values(GENRE_REFERENCE)) {
      expect(Object.keys(GENRE_GROUPS)).toContain(entry.family);
    }
  });

  it('ориентиры канона набраны традициями, без имён авторов', () => {
    const detective = getGenreInfo('Детектив')!;
    // Справочник печатается в промпт: имена авторов из него убраны, ориентиры —
    // жанровые линии, а не список для подражания.
    expect(detective.landmarks.length).toBeGreaterThanOrEqual(2);
    expect(detective.landmarks.join(' ')).not.toMatch(/[A-Z][a-z]+ [A-Z][a-z]+/);
  });

  it('lists absorbed synonyms and subgenres under the canon', () => {
    expect(getGenreInfo('Космоопера')!.aliases).toContain('космическая опера');
    expect(getGenreInfo('Хоррор')!.aliases).toContain('ужасы / мистика');
    expect(getGenreInfo('Альтернативная история')!.aliases).toContain('попаданцы');
  });

  /**
   * Жанровые наборы промптов принесли три собственных канона. Славянское
   * фэнтези перестало схлопываться в историческое: у него своя обрядность и свой
   * набор текстов, поэтому «где живёт жанр» отвечает отдельная карточка.
   */
  it('держит каноны жанровых наборов отдельными записями', () => {
    for (const canon of ['Славянское фэнтези', 'Сянься', 'Хроноопера']) {
      const entry = getGenreInfo(canon)!;
      expect(entry).not.toBeNull();
      expect(entry.name).toBe(canon);
      expect(entry.source).toBe('catalog');
      expect(entry.description.length).toBeGreaterThan(0);
      expect(entry.landmarks.length).toBeGreaterThanOrEqual(2);
    }
    expect(getGenreInfo('Историческое фэнтези')!.aliases).not.toContain('славянское фэнтези');
  });
});

describe('reference helpers', () => {
  it('returns null for unknown and empty names', () => {
    expect(getGenreInfo('Ситком в космосе')).toBeNull();
    expect(getGenreInfo('')).toBeNull();
  });

  it('returns description and landmarks for a canon', () => {
    const info = getGenreInfo('Космоопера')!;
    expect(info.description.length).toBeGreaterThan(40);
    expect(info.landmarks.length).toBeGreaterThanOrEqual(2);
  });

  it('groups entries by family and covers every family', () => {
    const families = getGenreFamilies();
    expect(families).toEqual(Object.keys(GENRE_GROUPS));
    let total = 0;
    for (const family of families) {
      const entries = getGenresByFamily(family);
      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) expect(entry.family).toBe(family);
      total += entries.length;
    }
    expect(total).toBe(CANONICAL_GENRES.length);
  });

  it('sorts entries inside a family', () => {
    const entries = getGenresByFamily('Детектив и триллер').map(entry => entry.name);
    expect(entries).toEqual([...entries].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  });
});
