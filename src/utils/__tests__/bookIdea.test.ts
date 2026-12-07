import { describe, it, expect } from 'vitest';
import {
  describeIdeaFixes,
  emptyBookIdea,
  hasBookIdeaContent,
  normalizeBookIdea,
} from '../bookIdea';
import { CONTENT_WARNING_TAGS } from '../../data/audienceOptions';
import { CANONICAL_GENRES } from '../../data/genreAliases';
import {
  CHAPTER_WORD_MAX,
  CHAPTER_WORD_MIN,
  DEFAULT_CHAPTER_WORD_RANGE,
  STORY_CHAPTER_COUNT_MAX,
} from '../chapterVolume';

/**
 * Нормализация идеи книги.
 *
 * Здесь проверяется главное свойство: ответ модели не попадает в мастер как
 * есть. Всё, что мастер не умеет хранить (жанр вне списка, двадцать пять глав у
 * рассказа, `min` больше `max`, чужой тег предупреждения), приводится к его
 * состоянию, а причина попадает в список исправлений для превью.
 */
const KNOWN_GENRES = [CANONICAL_GENRES[0], CANONICAL_GENRES[1]];

describe('normalizeBookIdea: границы типа произведения', () => {
  it('сжимает 25 глав рассказа до предела рассказа и объясняет фикс', () => {
    const { value, fixes } = normalizeBookIdea({
      kind: 'story',
      chapterCount: 25,
      chapterWordMin: 500,
      chapterWordMax: 900,
    });

    expect(value.chapterCount).toBe(STORY_CHAPTER_COUNT_MAX);
    expect(describeIdeaFixes(fixes)).toContain(`Глав: 25 → ${STORY_CHAPTER_COUNT_MAX} (рассказ)`);
  });

  it('число глав книги не уходит за верхнюю границу', () => {
    const { value, fixes } = normalizeBookIdea({ kind: 'book', chapterCount: 400 });

    expect(value.chapterCount).toBeLessThan(400);
    expect(describeIdeaFixes(fixes).some(fix => fix.includes('(предел книги)'))).toBe(true);
  });
});

describe('normalizeBookIdea: жанры', () => {
  it('отбрасывает жанр, которого нет в переданном списке', () => {
    const { value, fixes } = normalizeBookIdea(
      { genres: ['Космоопера', KNOWN_GENRES[0]] },
      { knownGenres: KNOWN_GENRES }
    );

    expect(value.genres).toEqual([KNOWN_GENRES[0]]);
    expect(describeIdeaFixes(fixes)).toContain(
      'Жанр «Космоопера» убран: его нет в списке'
    );
  });

  it('оставляет не больше лимита композера стиля', () => {
    const known = CANONICAL_GENRES.slice(0, 6);
    const { value, fixes } = normalizeBookIdea({ genres: [...known] }, { knownGenres: [...known] });

    expect(value.genres.length).toBe(4);
    expect(fixes.some(fix => fix.kind === 'genreLimit')).toBe(true);
  });
});

describe('normalizeBookIdea: аудитория и объём', () => {
  it('переворачивает объём главы, если min больше max', () => {
    const { value, fixes } = normalizeBookIdea({ chapterWordMin: 2000, chapterWordMax: 900 });

    expect(value.chapterWordRange).toEqual({ min: 900, max: 2000 });
    expect(describeIdeaFixes(fixes)).toContain('Объём главы: 2000–900 → 900–2000');
  });

  it('зажимает объём в допустимые границы', () => {
    const { value } = normalizeBookIdea({ chapterWordMin: 10, chapterWordMax: 999999 });

    expect(value.chapterWordRange.min).toBe(CHAPTER_WORD_MIN);
    expect(value.chapterWordRange.max).toBe(CHAPTER_WORD_MAX);
  });

  it('оставляет только теги из фиксированного списка предупреждений', () => {
    const { value, fixes } = normalizeBookIdea({
      contentWarnings: [CONTENT_WARNING_TAGS[0], 'Психологическое давление'],
    });

    expect(value.contentWarnings).toEqual([CONTENT_WARNING_TAGS[0]]);
    expect(describeIdeaFixes(fixes).some(fix => fix.includes('Психологическое давление'))).toBe(
      true
    );
  });

  it('понимает возрастную категорию по подписи', () => {
    const { value, fixes } = normalizeBookIdea({ age: 'Взрослая' });

    expect(value.age).toBe('adult');
    expect(fixes.some(fix => fix.kind === 'age')).toBe(false);
  });

  it('неизвестную категорию меняет на «взрослую» с исправлением', () => {
    const { value, fixes } = normalizeBookIdea({ age: 'для всех' });

    expect(value.age).toBe('adult');
    expect(describeIdeaFixes(fixes).some(fix => fix.startsWith('Аудитория:'))).toBe(true);
  });
});

describe('normalizeBookIdea: пустой и битый ответ', () => {
  it('на пустом объекте даёт дефолты и подсказки, без исключения', () => {
    const { value, warnings, fixes } = normalizeBookIdea(null);

    expect(value).toEqual(emptyBookIdea());
    expect(value.chapterWordRange).toEqual(DEFAULT_CHAPTER_WORD_RANGE);
    expect(fixes).toEqual([]);
    expect(warnings.length).toBeGreaterThan(0);
    expect(hasBookIdeaContent(value)).toBe(false);
  });

  it('на мусоре не бросает: строки и числа приводятся, лишнее теряется', () => {
    const { value } = normalizeBookIdea({
      title: '  Тихий Архив  ',
      chapterCount: '12',
      genres: 'Нуар',
      contentWarnings: 'Насилие',
      extra: { nested: true },
    });

    expect(value.title).toBe('Тихий Архив');
    expect(value.chapterCount).toBe(12);
  });
});
