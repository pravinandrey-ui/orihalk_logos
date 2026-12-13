import { describe, expect, it } from 'vitest';
import { planBookReplace } from '../bookReplace';
import { makeBook, makeChapter } from '../../test/factories';

function bookWith(...contents: string[]) {
  return makeBook({
    chapters: contents.map((content, index) =>
      makeChapter({ number: index + 1, title: `Глава ${index + 1}`, content })
    ),
  });
}

describe('planBookReplace', () => {
  it('заменяет по всем главам и считает совпадения', () => {
    const plan = planBookReplace(bookWith('Маяк и маяк.', 'Маяк погас.'), 'маяк', 'свет');
    expect(plan.total).toBe(3);
    expect(plan.chapters).toHaveLength(2);
    expect(plan.chapters[0].content).toBe('свет и свет.');
    expect(plan.chapters[0].original).toBe('Маяк и маяк.');
    expect(plan.chapters[1].content).toBe('свет погас.');
  });

  it('учитывает регистр по флагу', () => {
    expect(planBookReplace(bookWith('Маяк маяк'), 'Маяк', 'Свет', { caseSensitive: true }).total).toBe(
      1
    );
  });

  it('ограничивается одной главой', () => {
    const book = bookWith('Маяк.', 'Маяк.');
    const plan = planBookReplace(book, 'Маяк', 'Свет', { chapterId: book.chapters[1].id });
    expect(plan.chapters.map(item => item.chapterNumber)).toEqual([2]);
    expect(plan.total).toBe(1);
  });

  it('короткий запрос не планирует замену', () => {
    expect(planBookReplace(bookWith('Маяк'), 'м', 'свет').total).toBe(0);
  });

  it('не ломает маркеры иллюстраций и сносок', () => {
    const plan = planBookReplace(bookWith('![[img:asset-1|Маяк]] и [^1] маяк.'), 'img', 'свет');
    expect(plan.total).toBe(0);
    expect(
      planBookReplace(bookWith('![[img:asset-1|Маяк]] и [^1] маяк.'), 'Маяк', 'Свет').total
    ).toBe(1);
  });
});
