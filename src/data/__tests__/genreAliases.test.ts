import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  CANONICAL_GENRES,
  CATALOG_ONLY_GENRES,
  CSV_ONLY_GENRES,
  GENRE_GROUPS,
  canonicalizeForMatch,
  canonicalizeGenre,
  canonicalizeGenres,
  canonicalizeTechniques,
  isCatalogOnly,
  isCsvOnly,
} from '../genreAliases';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('canonicalizeGenre', () => {
  it('keeps canonical names untouched and silent', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const genre of CANONICAL_GENRES) {
      expect(canonicalizeGenre(genre)).toBe(genre);
    }
    // Канон сводится к себе через самоссылки индекса, а не «мимо таблицы».
    expect(warn).not.toHaveBeenCalled();
  });

  it('canonicalizes the catalog spellings that used to leak', () => {
    expect(canonicalizeGenre('Модернизм')).toBe('Модернизм');
    expect(canonicalizeGenre('ЛитRPG')).toBe('ЛитRPG');
    expect(canonicalizeGenre('Грустная девушка')).toBe('Грустная девушка');
  });

  it('is case-insensitive', () => {
    expect(canonicalizeGenre('фэнтези')).toBe('Фэнтези');
    expect(canonicalizeGenre('ГОРОДСКОЕ ФЭНТЕЗИ')).toBe('Городское фэнтези');
  });

  it('normalizes dashes and punctuation', () => {
    expect(canonicalizeGenre('  Космоопера  ')).toBe('Космоопера');
    expect(canonicalizeGenre('Лит-РПГ')).toBe('ЛитRPG');
    expect(canonicalizeGenre('Кибер-панк')).toBe('Киберпанк');
  });

  it('treats ё/е as equivalent in alias keys', () => {
    expect(canonicalizeGenre('твердая НФ')).toBe('Научная фантастика');
    expect(canonicalizeGenre('Твёрдая НФ')).toBe('Научная фантастика');
  });

  it('сводит английское и гибридное написание к канонам без предупреждения', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(canonicalizeGenre('fantasy')).toBe('Фэнтези');
    expect(canonicalizeGenres(['Стимпанк-детектив'])).toEqual(['Стимпанк']);
    // Оба ярлыка — часть таблицы, поэтому утечки в stderr быть не должно.
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps unknown genres as-is (custom genres do not disappear)', () => {
    // Единственное место, где предупреждение о неизвестном жанре — суть кейса:
    // проверяем и результат, и сам факт сигнала (иначе утечка каталога станет
    // невидимой).
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(canonicalizeGenre('Ситком в космосе')).toBe('Ситком в космосе');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('returns an empty string for blank input', () => {
    expect(canonicalizeGenre('   ')).toBe('');
  });
});

describe('preserved synonyms', () => {
  it('keeps the previous rich canons instead of flattening them', () => {
    expect(canonicalizeGenre('Абсурд')).toBe('Театр абсурда');
    expect(canonicalizeGenre('Модернистский роман')).toBe('Модернизм');
    expect(canonicalizeGenre('Постмодерн')).toBe('Постмодернизм');
    expect(canonicalizeGenre('НФ')).toBe('Научная фантастика');
    expect(canonicalizeGenre('Сай-фай')).toBe('Научная фантастика');
    expect(canonicalizeGenre('Янг-эдалт')).toBe('Янг-эдалт');
  });

  it('collapses catalog compound labels onto canonical genres', () => {
    expect(canonicalizeGenre('Космическая опера')).toBe('Космоопера');
    expect(canonicalizeGenre('Попаданцы / Альтернативная история')).toBe('Альтернативная история');
    expect(canonicalizeGenre('Ужасы / Мистика')).toBe('Хоррор');
    expect(canonicalizeGenre('СССР / Ретро-детектив')).toBe('Исторический детектив');
    expect(canonicalizeGenre('Триллер / Детектив')).toBe('Триллер');
  });

  it('collapses the catalog labels that came with the last author update', () => {
    // Ярлыки, которые до обновления каталога «пролетали» мимо канонизации.
    expect(canonicalizeGenre('Мифологическая поэма')).toBe('Поэма');
    expect(canonicalizeGenre('Роман-река')).toBe('Роман');
    expect(canonicalizeGenre('Тайный город')).toBe('Городское фэнтези');
    expect(canonicalizeGenre('Метафизика')).toBe('Философский роман');
    expect(canonicalizeGenre('Минимализм')).toBe('Современная проза');
    expect(canonicalizeGenre('Проза')).toBe('Современная проза');
    expect(canonicalizeGenre('Перевод')).toBe('Современная проза');
    expect(canonicalizeGenre('Христианская притча')).toBe('Притча');
  });

  it('does not mint a new canon for those labels', () => {
    const labels = [
      'Мифологическая поэма',
      'Роман-река',
      'Тайный город',
      'Метафизика',
      'Минимализм',
      'Проза',
      'Перевод',
      'Христианская притча',
    ];
    for (const label of labels) {
      expect(CANONICAL_GENRES).toContain(canonicalizeGenre(label));
      expect(CANONICAL_GENRES).not.toContain(label);
    }
  });

  it('keeps semantically distinct genres apart', () => {
    expect(canonicalizeGenre('Поэма')).not.toBe(canonicalizeGenre('Поэзия'));
    expect(canonicalizeGenre('Триллер')).not.toBe(canonicalizeGenre('Хоррор'));
    expect(canonicalizeGenre('Роман')).not.toBe(canonicalizeGenre('Роман-эпопея'));
  });
});

describe('canonicalizeGenres', () => {
  it('deduplicates synonyms while preserving order', () => {
    expect(
      canonicalizeGenres(['Космическая опера', 'космоопера', 'Киберпанк', '  '])
    ).toEqual(['Космоопера', 'Киберпанк']);
  });

  it('handles null and undefined input', () => {
    expect(canonicalizeGenres(null)).toEqual([]);
    expect(canonicalizeGenres(undefined)).toEqual([]);
  });
});

describe('canonicalizeTechniques', () => {
  it('keeps techniques as techniques — a craft technique never becomes a genre', () => {
    // «Гротеск» — приём, хотя в жанровой таблице он сведён к «Сатире».
    expect(canonicalizeTechniques(['ирония', 'поток сознания', 'гротеск'])).toEqual([
      'ирония',
      'поток сознания',
      'гротеск',
    ]);
  });

  it('trims, collapses spaces and deduplicates', () => {
    expect(canonicalizeTechniques(['  Ирония  ', 'Ирония', 'Поток  сознания', ''])).toEqual([
      'Ирония',
      'Поток сознания',
    ]);
  });

  it('does not warn about unknown techniques', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    canonicalizeTechniques(['Физиологичная образность', 'ЛитRPG', 'Алкогольный герой']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('handles null and undefined input', () => {
    expect(canonicalizeTechniques(null)).toEqual([]);
    expect(canonicalizeTechniques(undefined)).toEqual([]);
  });
});

describe('provenance', () => {
  it('splits the canon list into CSV and catalog origins without overlap', () => {
    const csv = new Set(CSV_ONLY_GENRES);
    const catalogOnly = new Set(CATALOG_ONLY_GENRES);
    expect(CSV_ONLY_GENRES.length + CATALOG_ONLY_GENRES.length).toBe(CANONICAL_GENRES.length);
    for (const genre of CATALOG_ONLY_GENRES) {
      expect(csv.has(genre)).toBe(false);
    }
    for (const genre of CANONICAL_GENRES) {
      expect(csv.has(genre) || catalogOnly.has(genre)).toBe(true);
    }
  });

  it('exposes quick predicates that canonicalize their argument', () => {
    expect(isCsvOnly('космическая опера')).toBe(true);
    expect(isCatalogOnly('космическая опера')).toBe(false);
    expect(isCatalogOnly('литрпг')).toBe(true);
    expect(isCsvOnly('литрпг')).toBe(false);
  });
});

describe('GENRE_GROUPS', () => {
  it('covers every canon exactly once', () => {
    const seen = new Map<string, string>();
    for (const [family, genres] of Object.entries(GENRE_GROUPS)) {
      for (const genre of genres) {
        expect(seen.has(genre)).toBe(false);
        seen.set(genre, family);
      }
    }
    for (const genre of CANONICAL_GENRES) {
      expect(seen.has(genre)).toBe(true);
    }
    expect(seen.size).toBe(CANONICAL_GENRES.length);
  });

  it('keeps families non-empty', () => {
    for (const genres of Object.values(GENRE_GROUPS)) {
      expect(genres.length).toBeGreaterThan(0);
    }
  });
});

describe('canonicalizeForMatch', () => {
  it('lower-cases the canon for token matching', () => {
    expect(canonicalizeForMatch('Космическая опера')).toBe('космоопера');
  });
});
