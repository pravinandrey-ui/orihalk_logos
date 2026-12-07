import { describe, it, expect } from 'vitest';
import { AuthorStylePresetSchema, AuthorStyleProfileSchema, AuthorStyleV5Schema } from '../schemas';
import { canonicalizeGenres, canonicalizeGenre } from '../genreAliases';

/** Бывший v4-профиль: плоские жанры + текстовое `style_description`. */
const legacyV4 = {
  rank: 5,
  name: 'Классик',
  genres: ['Роман', 'Реализм'],
  style_description: 'Плотное описание стиля.',
  notable_works: ['Книга'],
};

const v5 = {
  rank: 4,
  name: 'Лев Толстой',
  genres: { primary: 'Роман-эпопея', market: ['Реализм'], techniques: ['Диалектика души'] },
  style: {
    syntax: 'Длинные периоды.',
    lexicon: 'Бытовая лексика.',
    metaphor: 'Вещественные сравнения.',
    tempo: 'переменный',
    pov: 'Всеведущий автор.',
    tonality: 'Сдержанный.',
    sampleQuote: 'Все счастливые семьи похожи друг на друга.',
    quoteSource: 'public-domain',
    antiPatterns: ['Пафос', 'Поэтизмы', 'Картонные герои'],
  },
  notable_works: ['Война и мир'],
};

describe('AuthorStyleProfileSchema (v5-only)', () => {
  it('no longer accepts a legacy v4 profile', () => {
    expect(AuthorStyleProfileSchema.safeParse(legacyV4).success).toBe(false);
  });

  it('accepts a v5 profile', () => {
    const parsed = AuthorStyleProfileSchema.parse(v5);
    expect(parsed.style.tempo).toBe('переменный');
  });

  it('requires quoteSource when sampleQuote is present', () => {
    const broken = { ...v5, style: { ...v5.style, quoteSource: undefined } };
    const result = AuthorStyleV5Schema.safeParse(broken);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some(i => i.path.includes('quoteSource'))).toBe(true);
    }
  });

  it('allows a profile without a sample quote', () => {
    const { sampleQuote: _q, quoteSource: _s, ...noQuote } = v5.style;
    expect(AuthorStyleV5Schema.safeParse({ ...v5, style: noQuote }).success).toBe(true);
  });

  it('enforces antiPatterns bounds of 1–5', () => {
    const empty = { ...v5, style: { ...v5.style, antiPatterns: [] } };
    expect(AuthorStyleV5Schema.safeParse(empty).success).toBe(false);

    const tooMany = {
      ...v5,
      style: { ...v5.style, antiPatterns: ['a', 'b', 'c', 'd', 'e', 'f'] },
    };
    expect(AuthorStyleV5Schema.safeParse(tooMany).success).toBe(false);
  });

  it('rejects an unknown tempo operator', () => {
    const broken = { ...v5, style: { ...v5.style, tempo: 'стремительный' } };
    expect(AuthorStyleV5Schema.safeParse(broken).success).toBe(false);
  });

  it('caps sampleQuote at 500 characters', () => {
    const broken = { ...v5, style: { ...v5.style, sampleQuote: 'я'.repeat(501) } };
    expect(AuthorStyleV5Schema.safeParse(broken).success).toBe(false);
  });
});

describe('AuthorStylePresetSchema', () => {
  it('accepts an author-less style preset', () => {
    const preset = {
      id: 'noir',
      name: 'Сухой нуар',
      genre: 'Триллер / Детектив',
      style: { ...v5.style },
    };
    const parsed = AuthorStylePresetSchema.parse(preset);
    expect(parsed.name).toBe('Сухой нуар');
    expect(parsed.genre).toBe('Триллер / Детектив');
  });

  it('requires an id and a name', () => {
    expect(AuthorStylePresetSchema.safeParse({ style: v5.style }).success).toBe(false);
    expect(AuthorStylePresetSchema.safeParse({ id: 'x', name: '', style: v5.style }).success).toBe(
      false
    );
  });
});

describe('genre canonicalization', () => {
  it('maps known synonyms', () => {
    expect(canonicalizeGenre('Абсурд')).toBe('Театр абсурда');
    expect(canonicalizeGenre('Модернистский роман')).toBe('Модернизм');
    expect(canonicalizeGenre('Постмодерн')).toBe('Постмодернизм');
  });

  it('dedupes synonyms and trims', () => {
    expect(canonicalizeGenres(['Постмодерн', 'Постмодернизм', '  Сатира  '])).toEqual([
      'Постмодернизм',
      'Сатира',
    ]);
  });

  it('applies canonicalization inside the schema', () => {
    const parsed = AuthorStyleProfileSchema.parse({
      ...v5,
      genres: { primary: 'Роман', market: ['Абсурд', 'Театр абсурда'], techniques: [] },
    });
    expect(parsed.genres.market).toEqual(['Театр абсурда']);
  });
});
