import { describe, it, expect } from 'vitest';
import type { Book, Chapter } from '../../types/book';
import type { CreativeBrief } from '../../types/creativeBrief';
import { buildBriefSeed } from '../briefSeed';
import { isBriefStructureCreated } from '../briefSeedStatus';

const BRIEF: CreativeBrief = {
  conflict: 'Ирис против Виктора',
  arc: 'Ирис учится доверять',
  hooks: ['Погоня по крышам порта'],
  turningPoints: ['Встреча с предателем'],
  finale: 'Развязка на маяке',
};

function seedTitles(): string[] {
  return buildBriefSeed(BRIEF).chapters.map(ch => ch.title);
}

function chapter(title: string, content = ''): Chapter {
  return {
    id: `c-${title}`,
    number: 1,
    title,
    plan: '',
    content,
    entitiesChanged: [],
    contentHistory: [],
    wordCount: 0,
  };
}

function makeBook(partial: Partial<Book> = {}): Book {
  return {
    id: 'b1',
    title: 'Книга',
    genre: 'Проза',
    synopsis: '',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [],
    createdAt: 0,
    updatedAt: 0,
    ...partial,
  };
}

describe('isBriefStructureCreated', () => {
  it('верит отметке применения', () => {
    const book = makeBook({ briefSeedAppliedAt: 123 });

    expect(isBriefStructureCreated(book)).toBe(true);
    expect(isBriefStructureCreated(null)).toBe(false);
  });

  it('без брифа структуры быть не может', () => {
    expect(isBriefStructureCreated(makeBook())).toBe(false);
  });

  it('узнаёт книгу без отметки по хвосту глав (старые книги)', () => {
    const titles = seedTitles();
    const book = makeBook({
      creativeBrief: BRIEF,
      // Написанная глава остаётся первой, сид дописывается в конец.
      chapters: [chapter('Мой пролог', 'Текст.'), ...titles.map(title => chapter(title))],
    });

    expect(titles.length).toBeGreaterThan(0);
    expect(isBriefStructureCreated(book)).toBe(true);
  });

  it('не считает структуру созданной, если названия разошлись', () => {
    const titles = seedTitles();
    const book = makeBook({
      creativeBrief: BRIEF,
      chapters: [...titles.slice(1).map(title => chapter(title)), chapter('Совсем другая глава')],
    });

    expect(isBriefStructureCreated(book)).toBe(false);
  });

  it('не считает структуру созданной, если глав меньше сида', () => {
    const titles = seedTitles();
    const book = makeBook({
      creativeBrief: BRIEF,
      chapters: [chapter(titles[0])],
    });

    expect(isBriefStructureCreated(book)).toBe(false);
  });
});
