import { describe, expect, it } from 'vitest';
import { buildSeriesBible } from '../seriesBible';
import { makeBook } from '../../test/factories';
import type { Character } from '../../types/entities';

function character(overrides: Partial<Character> = {}): Character {
  return { id: 'c1', name: 'Сомов', description: '', status: 'active', ...overrides };
}

function book(id: string, createdAt: number, characters: Character[], seriesId = 's1') {
  return makeBook({
    id,
    title: id,
    createdAt,
    seriesId,
    entities: { characters, locations: [], items: [], plotLines: [] },
  });
}

describe('buildSeriesBible', () => {
  it('сводит сущности серии и сохраняет источники', () => {
    const bible = buildSeriesBible(
      [
        book('b1', 1, [character({ description: 'Смотритель.' })]),
        book('b2', 2, [character({ id: 'c2', description: 'Смотритель.' })], 'other'),
      ],
      's1'
    );
    expect(bible.books.map(item => item.id)).toEqual(['b1']);
    expect(bible.entities).toHaveLength(1);
    expect(bible.conflicts).toEqual([]);
  });

  it('не усредняет конфликт описаний и статусов', () => {
    const bible = buildSeriesBible(
      [
        book('b1', 1, [character({ description: 'Смотритель.' })]),
        book('b2', 2, [character({ id: 'c2', description: 'Хранитель.', status: 'deceased' })]),
      ],
      's1'
    );
    expect(bible.conflicts.map(item => item.field).sort()).toEqual(['description', 'status']);
    expect(bible.conflicts[0].values).toHaveLength(2);
  });

  it('пустая серия возвращает пустой канон', () => {
    expect(buildSeriesBible([], 'none')).toEqual({
      seriesId: 'none',
      books: [],
      entities: [],
      conflicts: [],
    });
  });
});
