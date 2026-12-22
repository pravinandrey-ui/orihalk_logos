import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories';
import { buildWorldMovement } from '../worldMovement';

describe('buildWorldMovement', () => {
  it('разносит персонажей и локации по главам и сценам из текста', () => {
    const book = makeBook({
      entities: {
        characters: [
          { id: 'c1', name: 'Виктор', description: '', status: 'active', location: 'Порт' },
          { id: 'c2', name: 'Марта', description: '', status: 'active', firstAppearance: 'глава 2' },
        ],
        locations: [
          { id: 'l1', name: 'Порт', description: '', status: 'active', currentInhabitants: ['c1'] },
          { id: 'l2', name: 'Маяк', description: '', status: 'active' },
        ],
        items: [],
        plotLines: [],
      },
      chapters: [
        makeChapter({
          id: 'ch1',
          number: 1,
          title: 'Прибытие',
          scenePlan: { place: 'Порт', pov: 'Виктор' },
          content: 'Виктор сошёл на берег в Порту.\n\n* * *\n\nНа маяке никого не было.',
        }),
        makeChapter({
          id: 'ch2',
          number: 2,
          title: 'Маяк',
          content: 'Марта поднялась на маяк.',
        }),
      ],
    });

    const movement = buildWorldMovement(book);
    expect(movement.chapters).toHaveLength(2);
    expect(movement.chapters[0].scenes).toHaveLength(2);
    expect(movement.chapters[0].scenes[0]).toMatchObject({
      place: 'Порт',
      pov: 'Виктор',
      characters: ['Виктор'],
    });
    expect(movement.chapters[0].scenes[1].locations).toEqual(['Маяк']);
    expect(movement.chapters[1].scenes[0].characters).toEqual(['Марта']);
    expect(movement.characters.find(c => c.name === 'Виктор')).toMatchObject({
      location: 'Порт',
      chapters: [1],
    });
    expect(movement.locations.find(l => l.name === 'Маяк')?.chapters).toEqual([1, 2]);
  });

  it('пустая книга даёт пустую карту без ошибок', () => {
    expect(buildWorldMovement(null)).toEqual({
      chapters: [],
      characters: [],
      locations: [],
      items: [],
    });
    expect(buildWorldMovement(makeBook({ chapters: [] })).chapters).toEqual([]);
  });
});
