import { describe, it, expect } from 'vitest';
import type { Book } from '../../types/book';
import { makeBook, makeChapter } from '../../test/factories';
import { analyzeProse, analyzeProseCached, classifyRange, compareTempo } from '../textMetrics';
import {
  buildBookScorecard,
  buildLimitations,
  longestEqualRun,
  median,
  overallVerdict,
  verdictLine,
} from '../bookScorecard';
import { buildStyleFingerprint, describeStyleFingerprint } from '../styleFingerprint';

/**
 * Стражи «Аналитики» как слоя чтения: метрики считаются по тексту, вердикт не
 * врёт при нехватке данных, отпечаток стиля не зависит от порядка выбора.
 */

const RANGE = { min: 800, max: 1600 };

describe('analyzeProse', () => {
  it('пустой текст даёт нули без деления на ноль', () => {
    const metrics = analyzeProse('   ');
    expect(metrics.hasText).toBe(false);
    expect(metrics.words).toBe(0);
    expect(metrics.sentences).toBe(0);
    expect(metrics.wordsPerSentence).toBe(0);
    expect(metrics.dialogueShare).toBe(0);
  });

  it('текст без терминаторов — одно предложение', () => {
    const metrics = analyzeProse('Маяк включился сам');
    expect(metrics.hasText).toBe(true);
    expect(metrics.sentences).toBe(1);
    expect(metrics.words).toBe(3);
    expect(metrics.wordsPerSentence).toBe(3);
  });

  it('повествование без реплик — нулевая доля диалога', () => {
    const metrics = analyzeProse('Он вышел из дома. Дождь шёл весь день.');
    expect(metrics.sentences).toBe(2);
    expect(metrics.dialogueSentences).toBe(0);
    expect(metrics.dialogueShare).toBe(0);
    // 8 слов на 2 предложения — ровно 4; 4.5 здесь арифметически неверно.
    expect(metrics.wordsPerSentence).toBe(4);
  });

  it('реплики считаются по тире и ёлочкам', () => {
    const metrics = analyzeProse('— Куда идём? — спросил он. Она ответила: «На маяк».');
    expect(metrics.sentences).toBeGreaterThan(1);
    expect(metrics.dialogueSentences).toBe(metrics.sentences);
    expect(metrics.dialogueShare).toBe(1);
  });
});

/**
 * Кэш метрик по объекту главы. Сохранение одной главы не должно пересчитывать
 * `analyzeProse` по всей книге — иначе «Аналитика» дорожает на каждое нажатие.
 */
describe('analyzeProseCached', () => {
  it('по тому же объекту отдаёт то же значение, по новому — пересчитывает', () => {
    const chapter = makeChapter({ content: 'Маяк включился сам.' });

    const first = analyzeProseCached(chapter);
    expect(first.words).toBe(3);
    // Тот же объект — тот же результат без повторного разбора.
    expect(analyzeProseCached(chapter)).toBe(first);

    // Иммутабельная правка даёт новый объект главы — метрики новые.
    const edited = { ...chapter, content: 'Маяк включился сам. Дождь шёл весь день.' };
    const next = analyzeProseCached(edited);
    expect(next).not.toBe(first);
    expect(next.words).toBe(7);
  });
});

describe('compareTempo', () => {
  it('без текста полос нет — карточка покажет пустое состояние', () => {
    expect(compareTempo(analyzeProse(''), RANGE)).toEqual([]);
  });

  it('медленный короткий текст — «ниже цели» по всем полосам', () => {
    const rows = compareTempo(analyzeProse('Маяк включился сам'), RANGE, 500);
    expect(rows.map(row => row.id)).toEqual(['sentence', 'dialogue', 'chapter']);
    expect(rows.every(row => row.status === 'below')).toBe(true);
    // Факт стоит рядом с оценкой: цифра округлена до одного знака.
    expect(rows[0].fact).toBe('3.0');
    expect(rows[1].fact).toBe('0%');
  });

  it('классы коридора включают границы', () => {
    expect(classifyRange(800, 800, 1600)).toBe('in-range');
    expect(classifyRange(1600, 800, 1600)).toBe('in-range');
    expect(classifyRange(1601, 800, 1600)).toBe('above');
    expect(classifyRange(Number.NaN, 800, 1600)).toBe('in-range');
  });
});

describe('buildBookScorecard', () => {
  const longChapter = (number: number) =>
    makeChapter({ number, plan: 'План главы.', content: 'слово '.repeat(900).trim() });

  it('без написанных глав все критерии unknown, а вердикт — «судить рано»', () => {
    const scorecard = buildBookScorecard(makeBook({ chapters: [] }));
    expect(scorecard.written).toBe(0);
    expect(scorecard.criteria).toHaveLength(6);
    expect(scorecard.unknownCount).toBe(6);
    expect(overallVerdict(scorecard)).toBe('insufficient');
  });

  it('мение трёх глав не даёт ложного «идёт по плану»', () => {
    const book = makeBook({ chapters: [longChapter(1), longChapter(2)] });
    const scorecard = buildBookScorecard(book);
    expect(scorecard.written).toBe(2);
    expect(overallVerdict(scorecard)).toBe('insufficient');
    expect(verdictLine('insufficient', scorecard, 0, 0)).toContain('судить рано');
  });

  it('план и объём в норме, когда главы в коридоре и с планом', () => {
    const book = makeBook({ chapters: [longChapter(1), longChapter(2), longChapter(3)] });
    const scorecard = buildBookScorecard(book);
    const plan = scorecard.criteria.find(criterion => criterion.id === 'plan');
    const volume = scorecard.criteria.find(criterion => criterion.id === 'volume');
    expect(plan?.status).toBe('ok');
    expect(volume?.status).toBe('ok');
  });

  it('без оценок Критика критерий качества — unknown с подсказкой', () => {
    const book = makeBook({ chapters: [longChapter(1), longChapter(2), longChapter(3)] });
    const quality = buildBookScorecard(book).criteria.find(criterion => criterion.id === 'quality');
    expect(quality?.status).toBe('unknown');
    expect(quality?.value).toContain('Критика');
  });

  it('две просадки дают вердикт failing', () => {
    const book = makeBook({
      chapters: [1, 2, 3].map(number =>
        makeChapter({ number, plan: '', content: 'Короткий текст.' })
      ),
    });
    const scorecard = buildBookScorecard(book);
    expect(scorecard.failCount).toBeGreaterThanOrEqual(2);
    expect(overallVerdict(scorecard)).toBe('failing');
  });
});

describe('buildLimitations', () => {
  it('всегда говорит о судье-модели и о ручных правках', () => {
    const book = makeBook({ chapters: [makeChapter({ content: 'Текст главы.' })] });
    const lines = buildLimitations({ book, manualEdits: 2, provenanceChapters: 1 }).join(' ');
    expect(lines).toContain('LLM-судья');
    expect(lines).toContain('правился вручную');
    expect(lines).toContain('1 из 1');
  });

  it('без провенанса честно говорит, что условий письма нет', () => {
    const book = makeBook({ chapters: [makeChapter({ content: 'Текст главы.' })] });
    const lines = buildLimitations({ book, manualEdits: 0, provenanceChapters: 0 }).join(' ');
    expect(lines).toContain('Условия прогона неизвестны');
  });

  it('пятая строка про сбой аудита промпта не молча отбрасывается', () => {
    const book = makeBook({ chapters: [makeChapter({ content: 'Текст главы.' })] });
    const lines = buildLimitations({
      book,
      manualEdits: 2,
      provenanceChapters: 1,
      promptAuditFailed: true,
    });
    expect(lines).toHaveLength(5);
    expect(lines[4]).toContain('Аудит собранного промпта недоступен');
  });
});

describe('median и longestEqualRun', () => {
  it('медиана устойчива к выбросу', () => {
    expect(median([100, 1000, 1200])).toBe(1000);
    expect(median([100, 200])).toBe(150);
    expect(median([])).toBe(0);
  });

  it('плато — серия одинаковых значений подряд', () => {
    expect(longestEqualRun([1, 1, 1, 2])).toBe(3);
    expect(longestEqualRun([1, 2, 3])).toBe(1);
    expect(longestEqualRun([undefined, undefined])).toBe(0);
  });
});

describe('buildStyleFingerprint', () => {
  const book = (genres: string[], authors: Array<[string, number]>): Book =>
    makeBook({
      styleConfig: {
        selectedGenres: genres,
        selectedAuthors: authors.map(([authorName, weight]) => ({ authorName, weight })),
      },
    });

  it('порядок жанров и авторов не важен', () => {
    const first = buildStyleFingerprint(book(['Мистика', 'Хоррор'], [['Пелевин', 60], ['Гоголь', 40]]));
    const second = buildStyleFingerprint(
      book(['Хоррор', 'Мистика'], [['Гоголь', 40], ['Пелевин', 60]])
    );
    expect(first).toBe(second);
    expect(first).toContain('Мистика+Хоррор');
  });

  it('веса входят в отпечаток: 90/10 — другие условия письма', () => {
    const balanced = buildStyleFingerprint(book([], [['Пелевин', 50], ['Гоголь', 50]]));
    const skewed = buildStyleFingerprint(book([], [['Пелевин', 90], ['Гоголь', 10]]));
    expect(balanced).not.toBe(skewed);
  });

  it('книга без стиля даёт пустой отпечаток и честную подпись', () => {
    const empty = buildStyleFingerprint(makeBook());
    expect(empty).toBe('');
    expect(describeStyleFingerprint(empty)).toBe('Стиль не задан');
  });
});
