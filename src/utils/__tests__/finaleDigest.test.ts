import { describe, it, expect } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories';
import {
  FINALE_DIGEST_CHAR_BUDGET,
  FINALE_LAST_CHAPTERS_DETAILED,
  FINALE_LAST_TAIL_CAP,
  buildChapterDigestBlock,
  buildLastChapterTail,
  chapterDigestLines,
} from '../finaleDigest';

/**
 * «Ход глав» вместо «пяти последних глав по 200 символов»: финализатор видит
 * всю книгу, но промпт остаётся в бюджете.
 */
function longText(length: number): string {
  return 'Слово '.repeat(Math.ceil(length / 6)).slice(0, length);
}

describe('chapterDigestLines', () => {
  it('все главы попадают в ход по порядку', () => {
    const book = makeBook({
      chapters: [3, 1, 2].map(number =>
        makeChapter({ number, title: `Сцена ${number}`, summary: `Итог главы ${number}.` })
      ),
    });
    const lines = chapterDigestLines(book);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('Глава 1 «Сцена 1» — итог: Итог главы 1.');
    expect(lines[2]).toContain('Глава 3');
  });

  it('источник строки — саммари, затем план, затем начало текста', () => {
    const book = makeBook({
      chapters: [
        makeChapter({ number: 1, summary: 'Саммари.', plan: 'План главы.' }),
        makeChapter({ number: 2, plan: 'Только план.', content: '' }),
        makeChapter({ number: 3, plan: '', content: 'Текст без плана.' }),
      ],
    });
    const lines = chapterDigestLines(book);
    expect(lines[0]).toContain('Саммари.');
    expect(lines[1]).toContain('Только план.');
    expect(lines[2]).toContain('Текст без плана.');
  });

  it('главы без саммари, плана и текста ход не засоряют', () => {
    const book = makeBook({
      chapters: [
        makeChapter({ number: 1, summary: 'Есть итог.', plan: '' }),
        makeChapter({ number: 2, plan: '', content: '' }),
      ],
    });
    expect(chapterDigestLines(book)).toHaveLength(1);
  });

  it('при перерасходе бюджета последние главы остаются отдельными строками', () => {
    const chapters = Array.from({ length: 40 }, (_, index) =>
      makeChapter({ number: index + 1, title: `Глава ${index + 1}`, summary: longText(400) })
    );
    const book = makeBook({ chapters });
    const lines = chapterDigestLines(book);

    expect(lines.join('\n').length).toBeLessThanOrEqual(FINALE_DIGEST_CHAR_BUDGET);
    // Последние три — всегда по строке на главу: без них не видно, чем книга
    // подошла к развязке.
    const tail = lines.slice(-FINALE_LAST_CHAPTERS_DETAILED);
    expect(tail.every(line => /^Глава \d+ «/.test(line))).toBe(true);
    expect(tail[tail.length - 1]).toContain('Глава 40 ');
    // Ранние главы сжаты группами, но книга всё равно представлена целиком.
    expect(lines.some(line => /^Главы \d+–\d+/.test(line))).toBe(true);
  });

  it('книга без глав не даёт пустого заголовка', () => {
    const book = makeBook({ chapters: [] });
    expect(chapterDigestLines(book)).toEqual([]);
    expect(buildChapterDigestBlock(book)).toBe('');
  });
});

describe('buildChapterDigestBlock', () => {
  it('начинается с заголовка блока', () => {
    const book = makeBook({ chapters: [makeChapter({ summary: 'Итог.' })] });
    const block = buildChapterDigestBlock(book);
    expect(block.split('\n')[0]).toBe('[ХОД ГЛАВ]');
    expect(block).toContain('Глава 1');
  });
});

describe('buildLastChapterTail', () => {
  it('берёт конец текста последней написанной главы, а не план', () => {
    const book = makeBook({
      chapters: [
        makeChapter({ number: 1, plan: 'План первой.', content: 'Текст первой главы.' }),
        makeChapter({ number: 2, plan: 'План второй.', content: 'Финальная строка книги.' }),
      ],
    });
    const tail = buildLastChapterTail(book);
    expect(tail.split('\n')[0]).toBe('[КОНЕЦ ПОСЛЕДНЕЙ ГЛАВЫ]');
    expect(tail).toContain('Финальная строка книги.');
    expect(tail).not.toContain('План второй.');
  });

  it('уважает кап: в промпт едет только хвост', () => {
    const book = makeBook({
      chapters: [makeChapter({ content: `${longText(FINALE_LAST_TAIL_CAP)}ХВОСТ-МАРКЕР` })],
    });
    const tail = buildLastChapterTail(book);
    expect(tail).toContain('ХВОСТ-МАРКЕР');
    expect(tail.length).toBeLessThan(FINALE_LAST_TAIL_CAP + 200);
  });

  it('без написанных глав блока нет', () => {
    expect(buildLastChapterTail(makeBook({ chapters: [makeChapter({ content: '' })] }))).toBe('');
  });
});
