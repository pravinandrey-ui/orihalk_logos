import { describe, it, expect } from 'vitest';
import {
  AUTHOR_SHEET_CHARS,
  CHARS_PER_WORD,
  bookVolume,
  chapterVolume,
  countVolume,
  estimateCharacters,
  formatAuthorSheets,
  formatGrouped,
  formatMetadataVolume,
  formatVolume,
  normalizeCounterFormats,
} from '../volumeCounters';

describe('countVolume', () => {
  it('считает слова и знаки с пробелами', () => {
    expect(countVolume('Тихий маяк светит')).toEqual({ words: 3, chars: 17 });
  });

  it('даёт нули на пустом тексте', () => {
    expect(countVolume('')).toEqual({ words: 0, chars: 0 });
    expect(countVolume('   ')).toEqual({ words: 0, chars: 3 });
    expect(countVolume(null)).toEqual({ words: 0, chars: 0 });
  });

  it('не считает маркеры авторской разметки', () => {
    // `*слово*` — одно слово и ровно пять знаков, как будто маркеров нет.
    expect(countVolume('*слово*')).toEqual({ words: 1, chars: 5 });
    expect(countVolume('**жирный** текст')).toEqual({ words: 2, chars: 12 });
    expect(countVolume('[[система]]')).toEqual({ words: 1, chars: 7 });
    expect(countVolume('> цитата')).toEqual({ words: 1, chars: 6 });
  });
});

describe('chapterVolume / bookVolume', () => {
  it('берёт сохранённый wordCount, если текста нет в объекте', () => {
    expect(chapterVolume({ wordCount: 42 })).toEqual({ words: 42, chars: 0 });
  });

  /**
   * Кэш по объекту главы: дерево глав и аналитика зовут `chapterVolume` на каждый
   * рендер. Стор обновляет книгу иммутабельно, поэтому «тот же объект» — это
   * «тот же текст», а изменённая глава приходит новым объектом.
   */
  it('не пересчитывает объём того же объекта и пересчитывает новый', () => {
    const chapter = { content: 'раз два три', wordCount: 3 };
    const first = chapterVolume(chapter);
    expect(first.words).toBe(3);

    // Тот же объект: значение берётся из кэша, повторного разбора нет.
    const cached = chapterVolume(chapter);
    expect(cached).toBe(first);

    // Новый объект (иммутабельная правка) — новое значение.
    const edited = { ...chapter, content: 'раз два три четыре пять' };
    expect(chapterVolume(edited).words).toBe(5);
    expect(chapterVolume(edited)).not.toBe(first);
  });

  it('суммирует объём книги по главам', () => {
    const volume = bookVolume([
      { content: 'раз два', wordCount: 2 },
      { content: 'три', wordCount: 1 },
    ]);

    expect(volume.words).toBe(3);
    expect(volume.chars).toBe(10);
  });
});

describe('форматирование', () => {
  it('группирует разряды пробелом без Intl', () => {
    expect(formatGrouped(1234)).toBe('1 234');
    expect(formatGrouped(0)).toBe('0');
    expect(formatGrouped(1234567)).toBe('1 234 567');
  });

  it('переводит знаки в авторские листы с двумя знаками', () => {
    expect(formatAuthorSheets(7210)).toBe('0,18');
    expect(formatAuthorSheets(AUTHOR_SHEET_CHARS)).toBe('1,00');
    expect(formatAuthorSheets(0)).toBe('0,00');
  });

  it('прогнозирует знаки по словам и согласован с авторским листом', () => {
    expect(CHARS_PER_WORD).toBeGreaterThan(1);
    expect(estimateCharacters(0)).toBe(0);
    expect(estimateCharacters(1200)).toBe(Math.round(1200 * CHARS_PER_WORD));
    // 24 главы × 1200 слов → ≈ 4,5 а.л.: диапазон планового объёма и счётчик
    // книги говорят на одном языке.
    expect(formatAuthorSheets(estimateCharacters(24 * 1200))).toBe('4,46');
    expect(formatAuthorSheets(estimateCharacters(24000))).toBe('3,72');
  });

  it('собирает строку в выбранной комбинации и в каноническом порядке', () => {
    const volume = { words: 1234, chars: 7210 };

    expect(formatVolume(volume)).toBe('0,18 а.л.');
    expect(formatVolume(volume, ['authorSheets', 'charsWithSpaces', 'words'])).toBe(
      '0,18 а.л. · 7 210 знаков · 1 234 слова'
    );
    expect(formatVolume(volume, ['words', 'authorSheets'])).toBe(
      '0,18 а.л. · 1 234 слова'
    );
  });

  it('согласует форму слова', () => {
    expect(formatVolume({ words: 1, chars: 1 }, ['words'])).toBe('1 слово');
    expect(formatVolume({ words: 5, chars: 5 }, ['words'])).toBe('5 слов');
  });
});

describe('normalizeCounterFormats', () => {
  it('сохраняет канонический порядок и не оставляет пустой набор', () => {
    expect(normalizeCounterFormats(['words', 'authorSheets'])).toEqual([
      'authorSheets',
      'words',
    ]);
    expect(normalizeCounterFormats([])).toEqual(['authorSheets']);
    expect(normalizeCounterFormats(null)).toEqual(['authorSheets']);
  });
});

describe('formatMetadataVolume', () => {
  it('без totalChars показывает только слова', () => {
    expect(formatMetadataVolume({ totalWords: 900 }, ['words', 'charsWithSpaces'])).toBe(
      '900 слов'
    );
  });

  it('с totalChars показывает всю выбранную комбинацию', () => {
    expect(
      formatMetadataVolume({ totalWords: 900, totalChars: 40000 }, ['words', 'authorSheets'])
    ).toBe('1,00 а.л. · 900 слов');
  });
});
