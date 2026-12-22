import { describe, it, expect } from 'vitest';
import type { Book } from '../../types/book';
import {
  CHAPTER_VOLUME_PRESETS,
  CHAPTER_WORD_MAX,
  CHAPTER_WORD_MIN,
  DEFAULT_CHAPTER_WORD_RANGE,
  countWrittenChapters,
  estimateWordsToTokens,
  formatChapterWordRange,
  isLongChapter,
  normalizeChapterWordRange,
  resolveChapterWordRange,
  resolvePromptVariables,
} from '../chapterVolume';

const asBook = (value: unknown) => value as unknown as Book;

/** Книга с главами: первые `written` — с текстом, остальные — только планы. */
const bookWithChapters = (total: number, written: number, targetChapterCount?: number) =>
  asBook({
    chapters: Array.from({ length: total }, (_, i) => ({
      id: `ch-${i + 1}`,
      number: i + 1,
      content: i < written ? `Текст главы ${i + 1}` : '',
      plan: '',
    })),
    ...(targetChapterCount ? { generationConfig: { targetChapterCount } } : {}),
  });

describe('countWrittenChapters', () => {
  it('считает только главы с непустым текстом', () => {
    expect(countWrittenChapters(bookWithChapters(5, 3))).toBe(3);
    expect(countWrittenChapters(bookWithChapters(5, 0))).toBe(0);
    expect(countWrittenChapters(bookWithChapters(5, 5))).toBe(5);
  });

  it('не падает на пустой книге', () => {
    expect(countWrittenChapters(null)).toBe(0);
    expect(countWrittenChapters(undefined)).toBe(0);
    expect(countWrittenChapters(asBook({ chapters: [] }))).toBe(0);
  });
});

describe('resolvePromptVariables', () => {
  it('берёт объём и число глав из настроек книги', () => {
    const book = asBook({
      generationConfig: { chapterWordRange: { min: 500, max: 1499 }, targetChapterCount: 12 },
      chapters: [],
    });

    // `storyCount`/`chaptersPerStory` — плейсхолдеры сборника: у книги и рассказа
    // они честно равны 1 (одна «единица» произведения), но входят в набор всегда.
    expect(resolvePromptVariables(book)).toEqual({
      chapterWords: '500–1499',
      chapterWordMin: '500',
      chapterWordMax: '1499',
      chapterCount: '12',
      chaptersToFinale: '12',
      finaleChapter: '12',
      storyCount: '1',
      chaptersPerStory: '1',
    });
  });

  it('считает остаток до финала по написанным главам', () => {
    const book = bookWithChapters(12, 8, 12);

    expect(resolvePromptVariables(book).chaptersToFinale).toBe('4');
    expect(resolvePromptVariables(book).finaleChapter).toBe('12');
  });

  it('не уходит в минус, если написано больше цели', () => {
    const book = bookWithChapters(5, 5, 3);

    expect(resolvePromptVariables(book).chaptersToFinale).toBe('0');
  });

  it('без явного ориентира не подставляет скрытый объём главы', () => {
    expect(resolvePromptVariables(null)).toEqual({
      chapterWords: 'не задан',
      chapterWordMin: '',
      chapterWordMax: '',
      chapterCount: '5',
      chaptersToFinale: '5',
      finaleChapter: '5',
      storyCount: '1',
      chaptersPerStory: '1',
    });
  });
});

describe('normalizeChapterWordRange', () => {
  it('returns the default for non-numeric or missing input', () => {
    expect(normalizeChapterWordRange(undefined)).toEqual(DEFAULT_CHAPTER_WORD_RANGE);
    expect(normalizeChapterWordRange(null)).toEqual(DEFAULT_CHAPTER_WORD_RANGE);
    expect(normalizeChapterWordRange('800-1600')).toEqual(DEFAULT_CHAPTER_WORD_RANGE);
    expect(normalizeChapterWordRange({ min: '800', max: 1600 })).toEqual(
      DEFAULT_CHAPTER_WORD_RANGE
    );
    expect(normalizeChapterWordRange({ min: NaN, max: 1600 })).toEqual(DEFAULT_CHAPTER_WORD_RANGE);
    expect(normalizeChapterWordRange({ min: 800 })).toEqual(DEFAULT_CHAPTER_WORD_RANGE);
  });

  it('rejects ranges where min is not below max', () => {
    expect(normalizeChapterWordRange({ min: 2000, max: 1000 })).toEqual(
      DEFAULT_CHAPTER_WORD_RANGE
    );
    expect(normalizeChapterWordRange({ min: 1000, max: 1000 })).toEqual(
      DEFAULT_CHAPTER_WORD_RANGE
    );
  });

  it('clamps values into [100, 10000] and rounds fractions', () => {
    expect(normalizeChapterWordRange({ min: 50, max: 2000 })).toEqual({
      min: CHAPTER_WORD_MIN,
      max: 2000,
    });
    expect(normalizeChapterWordRange({ min: 900, max: 999999 })).toEqual({
      min: 900,
      max: CHAPTER_WORD_MAX,
    });
    expect(normalizeChapterWordRange({ min: 499.4, max: 1500.6 })).toEqual({
      min: 499,
      max: 1501,
    });
    // После клампа оба значения схлопываются в 100 — min не меньше max, берём дефолт.
    expect(normalizeChapterWordRange({ min: 10, max: 20 })).toEqual(DEFAULT_CHAPTER_WORD_RANGE);
  });

  it('keeps a valid range untouched', () => {
    expect(normalizeChapterWordRange({ min: 500, max: 1500 })).toEqual({ min: 500, max: 1500 });
  });
});

describe('resolveChapterWordRange', () => {
  it('falls back to the default when there is no book or config', () => {
    expect(resolveChapterWordRange(null)).toEqual(DEFAULT_CHAPTER_WORD_RANGE);
    expect(resolveChapterWordRange(undefined)).toEqual(DEFAULT_CHAPTER_WORD_RANGE);
    expect(resolveChapterWordRange(asBook({}))).toEqual(DEFAULT_CHAPTER_WORD_RANGE);
    expect(resolveChapterWordRange(asBook({ generationConfig: {} }))).toEqual(
      DEFAULT_CHAPTER_WORD_RANGE
    );
  });

  it('reads a custom range from the book config', () => {
    expect(
      resolveChapterWordRange(
        asBook({ generationConfig: { chapterWordRange: { min: 500, max: 1500 } } })
      )
    ).toEqual({ min: 500, max: 1500 });
  });

  it('normalizes a broken stored range back to the default', () => {
    expect(
      resolveChapterWordRange(
        asBook({ generationConfig: { chapterWordRange: { min: 9000, max: 100 } } })
      )
    ).toEqual(DEFAULT_CHAPTER_WORD_RANGE);
  });
});

describe('formatting and estimation', () => {
  it('formats a range with a dash and «сл.»', () => {
    expect(formatChapterWordRange({ min: 800, max: 1600 })).toBe('800–1600 сл.');
  });

  it('estimates tokens from words with the Russian upper-bound constant', () => {
    // ~2.4 токена на слово для русской прозы: английская эвристика (×1.3)
    // занижала оценку примерно в 1.8 раза.
    expect(estimateWordsToTokens(0)).toBe(0);
    expect(estimateWordsToTokens(1000)).toBe(2400);
    expect(estimateWordsToTokens(1500)).toBe(3600);
  });

  it('flags long chapters above the warning threshold', () => {
    expect(isLongChapter({ min: 800, max: 1600 })).toBe(false);
    expect(isLongChapter({ min: 2500, max: 5000 })).toBe(true);
  });
});

describe('presets', () => {
  it('описывает размер главы, а не формат произведения', () => {
    expect(CHAPTER_VOLUME_PRESETS.map(p => p.label)).toEqual([
      'Короткая',
      'Средняя',
      'Длинная',
    ]);
    expect(CHAPTER_VOLUME_PRESETS.some(p => ['Роман', 'Повесть', 'Рассказ'].includes(p.label))).toBe(false);
  });
});
