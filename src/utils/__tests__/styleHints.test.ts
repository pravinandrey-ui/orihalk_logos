import { describe, it, expect } from 'vitest';
import type { ParsedChapter } from '../manuscriptImport/types';
import { STYLE_AVOID_MAX, STYLE_RULES_MAX } from '../../types/styleFeedback';
import {
  IMPORTED_STYLE_NAME,
  buildImportedGenerationConfig,
  buildImportedStyleConfig,
  deriveStyleHints,
  formatStyleHints,
  styleHintsSummary,
} from '../bookImport/styleHints';

/**
 * Наблюдения стиля — шаг «Стиль» и запись книги.
 *
 * Проверяем не «красивость» чисел, а два свойства: они считаются по тексту (а не
 * берутся из дефолтов жанра) и попадают в книгу теми же функциями, что показывает
 * предпросмотр. Отдельный регресс — кириллица: `\b` в JavaScript работает только
 * по латинице, из-за чего время повествования всегда оставалось «не определено».
 */

const chapter = (title: string, text: string): ParsedChapter => ({ title, text });

/** Абзац нужной длины: объём главы считается по словам. */
const words = (count: number): string => Array.from({ length: count }, () => 'слово').join(' ');

describe('deriveStyleHints: манера по тексту', () => {
  it('видит третье лицо и прошедшее время по частотным маркерам', () => {
    const hints = deriveStyleHints({
      chapters: [
        chapter(
          'Глава 1',
          [
            'Она вошла в дом и остановилась у порога.',
            '— Ты вернулась, — сказал он, не поднимая глаз.',
            'Он кивнул и вышел в сени.',
            '— Надолго?',
          ].join('\n')
        ),
      ],
    });

    expect(hints.pov).toBe('third');
    expect(hints.tense).toBe('past');
  });

  it('видит первое лицо', () => {
    const hints = deriveStyleHints({
      chapters: [chapter('Глава 1', 'Я вернулся домой поздно. Мне не спалось. Мы сидели молча.')],
    });

    expect(hints.pov).toBe('first');
    expect(hints.tense).toBe('past');
  });

  it('видит настоящее время', () => {
    const hints = deriveStyleHints({
      chapters: [chapter('Глава 1', 'Она идёт по улице. Он смотрит на неё. Мы ждём ответа.')],
    });

    expect(hints.tense).toBe('present');
  });

  it('на пустом тексте честно говорит «не определена», а не выдумывает манеру', () => {
    const hints = deriveStyleHints({ chapters: [] });

    expect(hints.pov).toBe('unknown');
    expect(hints.tense).toBe('unknown');
    expect(hints.useStyle).toBe(false);
    expect(hints.targetChapterCount).toBe(0);
    expect(formatStyleHints(hints)).toContain('не определена');
  });

  it('считает долю диалога по строкам с тире', () => {
    const hints = deriveStyleHints({
      chapters: [
        chapter(
          'Глава 1',
          [
            'Она вошла в дом.',
            '— Ты вернулась, — сказал он.',
            'Он кивнул.',
            '— Надолго?',
          ].join('\n')
        ),
      ],
    });

    expect(hints.dialogueShare).toBe(50);
  });
});

describe('deriveStyleHints: объём и рамка', () => {
  const chapters = [
    chapter('Глава 1', words(900)),
    chapter('Глава 2', words(1000)),
    chapter('Глава 3', words(1100)),
  ];

  it('берёт диапазон главы из медианы загруженных глав (±15%)', () => {
    const hints = deriveStyleHints({ chapters });

    expect(hints.chapterWordsMedian).toBe(1000);
    expect(hints.chapterWordRange).toEqual({ min: 850, max: 1150 });
    expect(hints.targetChapterCount).toBe(3);
    expect(hints.notes.join(' ')).toContain('медиана загруженных глав');
  });

  it('держит лимиты правил и «избегать» как у секретаря стиля', () => {
    const hints = deriveStyleHints({ chapters });

    expect(hints.styleRules.length).toBeLessThanOrEqual(STYLE_RULES_MAX);
    expect(hints.styleAvoid.length).toBeLessThanOrEqual(STYLE_AVOID_MAX);
    expect(hints.styleRules.length).toBeGreaterThan(0);
    for (const rule of [...hints.styleRules, ...hints.styleAvoid]) {
      expect(rule.length).toBeLessThanOrEqual(160);
    }
  });

  it('рекомендует набор промптов тем же резолвером, что мастер настройки', () => {
    const hints = deriveStyleHints({ chapters, genre: 'Фэнтези' });

    expect(typeof hints.promptSetId).toBe('string');
    expect(hints.promptSetId).not.toBe('');
  });
});

describe('наблюдения → книга', () => {
  const chapters = [chapter('Глава 1', `${words(900)} Она вошла в дом.`), chapter('Глава 2', words(1000))];
  const hints = deriveStyleHints({ chapters });

  it('пишет манеру как снимок профиля, а не правку каталога', () => {
    const styleConfig = buildImportedStyleConfig(hints, 'Фэнтези');

    expect(styleConfig).toBeTruthy();
    if (!styleConfig) return;
    expect(styleConfig.selectedGenres).toEqual(['Фэнтези']);
    expect(styleConfig.selectedAuthors[0].authorName).toBe(IMPORTED_STYLE_NAME);
    expect(styleConfig.selectedAuthors[0].styleProfile?.name).toBe(IMPORTED_STYLE_NAME);
    expect(styleConfig.styleRules?.length).toBe(hints.styleRules.length);
  });

  it('без галочки «использовать манеру» оставляет только правила', () => {
    const styleConfig = buildImportedStyleConfig({ ...hints, useStyle: false }, 'Фэнтези');

    expect(styleConfig).toBeTruthy();
    if (!styleConfig) return;
    expect(styleConfig.selectedAuthors).toEqual([]);
    expect(styleConfig.styleRules?.length).toBeGreaterThan(0);
  });

  it('пишет объём и число глав, учитывая «планирую продолжение»', () => {
    const base = buildImportedGenerationConfig(hints, 2);
    expect(base?.targetChapterCount).toBe(2);
    expect(base?.chapterWordRange).toEqual(hints.chapterWordRange);
    expect(base?.steps).toEqual([]);

    const planned = buildImportedGenerationConfig({ ...hints, plannedExtraChapters: 8 }, 2);
    expect(planned?.targetChapterCount).toBe(10);
  });

  it('без наблюдений ничего не выдумывает', () => {
    expect(buildImportedStyleConfig(null)).toBeUndefined();
    expect(buildImportedGenerationConfig(undefined, 3)).toBeUndefined();
    expect(styleHintsSummary(null)).toContain('не определён');
  });

  it('сводка шага «Результат» называет объём главы и набор', () => {
    const summary = styleHintsSummary(hints, 'Фэнтези');

    expect(summary).toContain('объём главы');
    expect(summary).toContain('набор «Фэнтези»');
  });
});
