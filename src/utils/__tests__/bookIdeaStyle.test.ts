import { describe, it, expect } from 'vitest';
import { describeIdeaFixes, normalizeBookIdea } from '../bookIdea';

/**
 * Профиль стиля из ответа «Придумать с ИИ».
 *
 * Стиль приезжает тем же JSON, что и идея, но проверяется **строгой** схемой v5:
 * битый профиль отбрасывается целиком с пометкой в `fixes`, а идея остаётся
 * применимой. Имя профиля всегда равно названию книги — «свой автор» в
 * Библиотеке называется так же, как история.
 */

const STYLE = {
  genres: { primary: 'Мистика', market: [], techniques: [] },
  style: {
    syntax: 'Короткие рубленые фразы.',
    lexicon: 'Бытовая лексика без украшений.',
    metaphor: 'Редкая и точная.',
    tempo: 'быстрый',
    pov: 'Третье лицо, ограниченное.',
    tonality: 'Тревожная.',
    sampleQuote: 'Пример фраз в этой манере, пересказ своими словами.',
    quoteSource: 'paraphrase',
    antiPatterns: ['пафос', 'штампы', 'длинные отступления'],
  },
  notable_works: [],
};

const IDEA = {
  title: 'Тихий Архив',
  kind: 'book',
  logline: 'Архивариус слышит книги.',
  synopsis: 'Архивариус находит рукопись, которая говорит с ним.',
  genres: ['Мистика'],
  age: 'adult',
  tone: 'Тревожно и тихо.',
  chapterCount: 6,
  chapterWordMin: 900,
  chapterWordMax: 1400,
  contentWarnings: [],
};

describe('normalizeBookIdea: профиль стиля', () => {
  it('валидный стиль проходит и называется по книге', () => {
    const result = normalizeBookIdea({ ...IDEA, style: STYLE });

    expect(result.value.style).toBeDefined();
    expect(result.value.style?.name).toBe('Тихий Архив');
    expect(result.value.style?.style.tempo).toBe('быстрый');
    expect(result.fixes.some(fix => fix.kind === 'style')).toBe(false);
  });

  it('битый стиль отбрасывается, идея остаётся', () => {
    const broken = {
      ...STYLE,
      style: { ...STYLE.style, tempo: 'стремительный' },
    };

    const result = normalizeBookIdea({ ...IDEA, style: broken });

    expect(result.value.style).toBeUndefined();
    expect(result.value.title).toBe('Тихий Архив');
    expect(describeIdeaFixes(result.fixes)).toContain('Стиль отброшен: не совпал со схемой');
  });

  it('без стиля в ответе пометки об отбрасывании нет', () => {
    const result = normalizeBookIdea(IDEA);

    expect(result.value.style).toBeUndefined();
    expect(result.fixes.some(fix => fix.kind === 'style')).toBe(false);
  });

  it('стиль без названия получает имя книги', () => {
    const result = normalizeBookIdea({ ...IDEA, style: STYLE });

    expect(result.value.style?.name).toBe(result.value.title);
  });
});
