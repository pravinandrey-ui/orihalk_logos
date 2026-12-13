import { describe, it, expect } from 'vitest';
import type { Book, Chapter } from '../../types/book';
import { makeBook, makeChapter } from '../../test/factories';
import {
  buildStyleMemoryBlock,
  collectChapterEdges,
  findSensoryAnchors,
  firstSentence,
  lastSentence,
  splitSentences,
  STYLE_MEMORY_SENSORY_MAX,
  STYLE_MEMORY_SENTENCE_MAX,
} from '../styleMemory';

function chapter(number: number, content: string): Chapter {
  return makeChapter({
    id: `ch-${number}`,
    number,
    title: `Глава ${number}`,
    content,
  });
}

function bookWith(chapters: Chapter[]): Book {
  return makeBook({ id: 'b', title: 'Книга', chapters });
}

describe('splitSentences', () => {
  it('держит кириллические многоточия одним концом предложения', () => {
    expect(splitSentences('Он молчал… Потом ушёл.')).toEqual(['Он молчал…', 'Потом ушёл.']);
    expect(splitSentences('Он молчал... Потом ушёл.')).toEqual(['Он молчал...', 'Потом ушёл.']);
  });

  it('текст без знаков остаётся одним предложением', () => {
    expect(splitSentences('Просто строка без точки')).toEqual(['Просто строка без точки']);
    expect(splitSentences('   ')).toEqual([]);
  });
});

describe('firstSentence / lastSentence', () => {
  it('даёт зачин и финал главы', () => {
    const text = 'Ветер срывал слова. Он шёл молча. Тьма сгущалась над лесом.';
    expect(firstSentence(text)).toBe('Ветер срывал слова.');
    expect(lastSentence(text)).toBe('Тьма сгущалась над лесом.');
  });

  it('обрезает длинное предложение по потолку памяти', () => {
    const long = `${'слово '.repeat(80)}конец.`;
    const opener = firstSentence(long);
    expect(opener.length).toBeLessThanOrEqual(STYLE_MEMORY_SENTENCE_MAX + 1);
    expect(opener.endsWith('…')).toBe(true);
  });
});

describe('buildStyleMemoryBlock', () => {
  it('для первой главы не появляется вовсе', () => {
    const book = bookWith([chapter(1, 'Первая глава.')]);
    expect(buildStyleMemoryBlock(book, 1)).toBe('');
    expect(collectChapterEdges(book, 1)).toEqual([]);
  });

  it('без текста прошлых глав блок пуст', () => {
    const book = bookWith([chapter(1, '   ')]);
    expect(buildStyleMemoryBlock(book, 2)).toBe('');
  });

  it('перечисляет зачины и финалы прошлых глав', () => {
    const book = bookWith([
      chapter(1, 'Ветер срывал слова. Середина. Он остался один.'),
      chapter(2, 'Дождь начался утром. Финал второй главы.'),
    ]);
    const block = buildStyleMemoryBlock(book, 3);

    expect(block).toContain('[СТИЛЕВАЯ ПАМЯТЬ КНИГИ — не повторяй]');
    expect(block).toContain('Зачины прошлых глав');
    expect(block).toContain('- Глава 1: «Ветер срывал слова.»');
    expect(block).toContain('- Глава 2: «Дождь начался утром.»');
    expect(block).toContain('Финалы прошлых глав');
    expect(block).toContain('- Глава 1: «Он остался один.»');
    expect(block).toContain('- Глава 2: «Финал второй главы.»');
  });

  it('глубина — последние три главы', () => {
    const book = bookWith([
      chapter(1, 'Зачин первый.'),
      chapter(2, 'Зачин второй.'),
      chapter(3, 'Зачин третий.'),
      chapter(4, 'Зачин четвёртый.'),
    ]);
    const edges = collectChapterEdges(book, 5);

    expect(edges.map(edge => edge.number)).toEqual([2, 3, 4]);
  });

  it('одинаковые финалы не дублируются', () => {
    const book = bookWith([
      chapter(1, 'Первый зачин. Конец.'),
      chapter(2, 'Второй зачин. Конец.'),
    ]);
    const block = buildStyleMemoryBlock(book, 3);

    expect(block.split('Конец.').length - 1).toBe(1);
  });

  it('будущие главы в память не попадают', () => {
    const book = bookWith([chapter(1, 'Было.'), chapter(5, 'Будет.')]);
    const block = buildStyleMemoryBlock(book, 3);

    expect(block).toContain('Было.');
    expect(block).not.toContain('Будет.');
  });
});

/**
 * Сенсорные приметы — третья часть памяти.
 *
 * Повтор запаха читатель замечает раньше, чем автор: «мокрый бетон» в двух
 * главах подряд выглядит ошибкой. Память считает это детерминированно и с
 * бюджетом: две приметы на главу, четыре строки на блок — иначе ветка промпта
 * начинает вытеснять текст главы.
 */
describe('сенсорные приметы прошлых глав', () => {
  it('находит запах, звук и телесную деталь в пределах лимита', () => {
    const anchors = findSensoryAnchors('Он замер. Пахло золой. Скрипнула дверь. Дрожали руки.', 2);
    expect(anchors).toEqual(['Пахло золой.', 'Скрипнула дверь.']);
  });

  it('сенсорная фраза прошлой главы попадает в блок', () => {
    const book = bookWith([
      chapter(1, 'Он вошёл и замер. В подъезде пахло мокрым бетоном. Свет не горел.'),
    ]);
    const block = buildStyleMemoryBlock(book, 2);

    expect(block).toContain('[СТИЛЕВАЯ ПАМЯТЬ КНИГИ — не повторяй]');
    expect(block).toContain('Сенсорные приметы прошлых глав');
    expect(block).toContain('- Глава 1: «В подъезде пахло мокрым бетоном.»');
  });

  it('одинаковые приметы не повторяются', () => {
    const book = bookWith([
      chapter(1, 'Первый зачин. В подъезде пахло мокрым бетоном. Конец.'),
      chapter(2, 'Второй зачин. В подъезде пахло мокрым бетоном. Конец.'),
    ]);
    const block = buildStyleMemoryBlock(book, 3);

    expect(block.split('пахло мокрым бетоном').length - 1).toBe(1);
  });

  it('лимиты соблюдены: две приметы на главу и четыре строки на блок', () => {
    const book = bookWith([
      chapter(1, 'Зачин. Пахло золой. Скрипнула дверь. Загудел лифт.'),
      chapter(2, 'Зачин два. Хрустнуло стекло. Пахло дымом.'),
      chapter(3, 'Зачин три. Звенела посуда. Дрожали руки.'),
    ]);
    const block = buildStyleMemoryBlock(book, 4);
    // Считаем только строки подраздела: зачины и финалы живут выше и своих
    // примет не добавляют.
    const sensorySection = block.slice(block.indexOf('Сенсорные приметы'));
    const sensoryLines = sensorySection.split('\n').filter(line => line.startsWith('- Глава'));

    expect(sensoryLines).toHaveLength(STYLE_MEMORY_SENSORY_MAX);
  });

  it('глава без сенсорики подраздел не создаёт', () => {
    const book = bookWith([
      chapter(1, 'Он вошёл. Он сел. Дело шло к вечеру.'),
      chapter(2, 'Он встал. Он вышел. Дело шло к утру.'),
    ]);
    const block = buildStyleMemoryBlock(book, 3);

    expect(block).toContain('Зачины прошлых глав');
    expect(block).not.toContain('Сенсорные приметы');
  });
});
