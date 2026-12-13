import { describe, it, expect } from 'vitest';
import { mentionsName, selectRelevantEntities } from '../entityRelevance';
import type { Book } from '../../types/book';

function makeBook(): Book {
  return {
    id: 'b1',
    title: 'Тестовая книга',
    genre: 'Фэнтези',
    synopsis: '',
    updatedAt: 1,
    entities: {
      characters: [
        {
          id: 'c1',
          name: 'Ария',
          status: 'active',
          description: 'героиня',
          location: 'l1',
          inventory: ['i1'],
          relationships: [],
        },
        { id: 'c2', name: 'Борис', status: 'active', description: 'фоновый', relationships: [] },
      ],
      locations: [
        { id: 'l1', name: 'Маяк', status: 'active', description: 'башня' },
        { id: 'l2', name: 'Порт', status: 'active', description: 'причал' },
      ],
      items: [
        { id: 'i1', name: 'Компас', status: 'active', ownerId: 'c1', description: 'артефакт' },
        { id: 'i2', name: 'Фонарь', status: 'active', description: 'обычный' },
      ],
      plotLines: [
        { id: 'p1', name: 'Поиск', status: 'in_progress', involvedCharacters: [], description: 'линия' },
        { id: 'p2', name: 'Старая вражда', status: 'resolved', involvedCharacters: [], description: 'итог' },
      ],
    },
    chapters: [],
  } as unknown as Book;
}

describe('mentionsName', () => {
  it('matches by word boundaries and ignores case', () => {
    expect(mentionsName('Он вошёл в маяк вечером.', 'Маяк')).toBe(true);
    expect(mentionsName('Он вошёл в Маяк.', 'Маяк')).toBe(true);
  });

  it('does not match a name inside a longer word', () => {
    expect(mentionsName('Маяковский читал стихи.', 'Маяк')).toBe(false);
  });
});

describe('selectRelevantEntities (Путь A)', () => {
  it('keeps mentioned entities, their direct links and active plot lines', () => {
    const { relevant, index } = selectRelevantEntities(makeBook(), 'Ария подняла компас.', 1);

    expect(relevant.characters.map(c => c.name)).toEqual(['Ария']);
    expect(relevant.locations.map(l => l.name)).toEqual(['Маяк']);
    expect(relevant.items.map(i => i.name)).toEqual(['Компас']);
    // Активная линия попадает в кадр всегда, завершённая — нет.
    expect(relevant.plotLines.map(p => p.name)).toEqual(['Поиск']);

    // Остальной мир уходит в компактный индекс «имя + статус».
    expect(index.characters.map(c => c.name)).toEqual(['Борис']);
    expect(index.locations.map(l => l.name)).toEqual(['Порт']);
    expect(index.items.map(i => i.name)).toEqual(['Фонарь']);
    // Закрытая линия в индекс не попадает вовсе: «не переигрывай развязку»
    // живёт в отдельной секции контекста, а строка индекса только занимала бы
    // бюджет (и не несла запрета).
    expect(index.plotLines).toHaveLength(0);
    expect(index.characters[0].status).toBe('active');
  });

  it('ставит важные сущности индекса впереди и сохраняет порядок Библии', () => {
    const book = makeBook();
    // Порт — «второстепенная», Маяк — без важности: Порт идёт первым, хотя в
    // Библии он второй. Внутри одной важности порядок остаётся авторским.
    book.entities.locations[1].importance = 'minor';
    book.entities.characters[1].importance = 'minor';

    const { relevant, index } = selectRelevantEntities(book, '', 1);

    expect(relevant.characters).toHaveLength(0);
    expect(index.locations.map(l => l.name)).toEqual(['Порт', 'Маяк']);
    expect(index.characters.map(c => c.importance)).toEqual(['minor', undefined]);
  });

  it('неактивные персонажи не теряются из индекса, а несут свой статус', () => {
    const book = makeBook();
    book.entities.characters[1].status = 'deceased';

    const { index } = selectRelevantEntities(book, 'Ария', 1);

    expect(index.characters.map(c => `${c.name}:${c.status}`)).toEqual(['Борис:deceased']);
  });

  it('always includes entities marked as main', () => {
    const book = makeBook();
    book.entities.characters[1].importance = 'main';

    const { relevant, index } = selectRelevantEntities(book, 'Ария подняла компас.', 1);

    expect(relevant.characters.map(c => c.name)).toEqual(['Ария', 'Борис']);
    expect(index.characters).toHaveLength(0);
  });

  it('pulls in the participants of a relevant plot line', () => {
    const book = makeBook();
    book.entities.plotLines[0].involvedCharacters = ['c2'];

    const { relevant } = selectRelevantEntities(book, 'Продолжаем поиск.', 1);

    expect(relevant.plotLines.map(p => p.name)).toEqual(['Поиск']);
    expect(relevant.characters.map(c => c.name)).toContain('Борис');
  });

  it('resolves links given by name as well as by id', () => {
    const book = makeBook();
    book.entities.characters[0].location = 'Маяк';

    const { relevant } = selectRelevantEntities(book, 'Ария', 1);

    expect(relevant.locations.map(l => l.name)).toEqual(['Маяк']);
  });

  it('returns everything in relevant and nothing in index when all entities are in frame', () => {
    const book = makeBook();
    for (const c of book.entities.characters) c.importance = 'main';
    for (const l of book.entities.locations) l.importance = 'main';
    for (const i of book.entities.items) i.importance = 'main';
    for (const p of book.entities.plotLines) p.importance = 'main';

    const { index } = selectRelevantEntities(book, '', 1);

    expect(index.characters).toHaveLength(0);
    expect(index.locations).toHaveLength(0);
    expect(index.items).toHaveLength(0);
    expect(index.plotLines).toHaveLength(0);
  });

  it('закрепляет и исключает сущности вручную', () => {
    const pinned = selectRelevantEntities(makeBook(), 'Продолжаем поиск.', 1, {
      pinned: ['c2'],
    });
    expect(pinned.relevant.characters.map(c => c.name)).toContain('Борис');

    const excluded = selectRelevantEntities(makeBook(), 'Ария подняла компас.', 1, {
      excluded: ['c1'],
    });
    expect(excluded.relevant.characters.map(c => c.name)).not.toContain('Ария');
    expect(excluded.index.characters.map(c => c.name)).not.toContain('Ария');
  });
});
