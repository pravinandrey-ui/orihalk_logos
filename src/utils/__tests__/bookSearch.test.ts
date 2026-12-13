import { describe, expect, it } from 'vitest';
import { searchBook } from '../bookSearch';
import { makeBook, makeChapter } from '../../test/factories';

function bookWith(...contents: string[]) {
  return makeBook({
    chapters: contents.map((content, index) =>
      makeChapter({ number: index + 1, title: `Глава ${index + 1}`, content })
    ),
  });
}

describe('searchBook', () => {
  it('находит совпадения по всем главам и даёт контекст', () => {
    const book = bookWith('Свет маяка дрожал.', 'Потом маяк погас.');
    const result = searchBook(book, 'маяк');
    expect(result.matches).toHaveLength(2);
    expect(result.chapters).toBe(2);
    expect(result.matches[0].chapterNumber).toBe(1);
    expect(result.matches[0].after).toContain('дрожал');
  });

  it('регистр не важен по умолчанию, но важен по флагу', () => {
    const book = bookWith('Маяк и маяк.');
    expect(searchBook(book, 'МАЯК').matches).toHaveLength(2);
    expect(searchBook(book, 'МАЯК', { caseSensitive: true }).matches).toHaveLength(0);
  });

  it('короткий запрос и пустая книга не ищут', () => {
    expect(searchBook(bookWith('Маяк'), 'м').matches).toEqual([]);
    expect(searchBook(null, 'маяк').matches).toEqual([]);
  });

  it('обрезает по лимиту и сообщает об этом', () => {
    const result = searchBook(bookWith('маяк '.repeat(20)), 'маяк', { limit: 5 });
    expect(result.matches).toHaveLength(5);
    expect(result.truncated).toBe(true);
  });

  it('не ищет внутри маркеров иллюстраций и сносок', () => {
    const book = bookWith('![[img:asset-1|Маяк]] и сноска[^1]. маяк.');
    const result = searchBook(book, 'img');
    expect(result.matches).toEqual([]);
    expect(searchBook(book, 'asset').matches).toEqual([]);
  });
});
