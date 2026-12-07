import { describe, it, expect } from 'vitest';
import {
  bridgeCandidates,
  buildIdeasInWorkBlock,
  ideasBlockFor,
  ideasForWork,
  ideasInWorkFor,
  ideaSourcesOf,
  normalizeIdeas,
  sourceChapterFor,
} from '../chapterIdeas';
import { makeBook, makeChapter } from '../../test/factories';

/**
 * «Идеи в работу»: нормализация, поиск главы-источника и текст блока промпта.
 *
 * Помощники чистые, поэтому проверяем главное правило: идеи принадлежат
 * главе-источнику, а в сборнике соседний рассказ их не подмешивает.
 */
describe('normalizeIdeas', () => {
  it('снимает маркеры списка, пустые строки и повторы', () => {
    expect(normalizeIdeas(['1. Маяк гаснет', '  ', '- Маяк гаснет', '2) Найти дневник'])).toEqual([
      'Маяк гаснет',
      'Найти дневник',
    ]);
  });

  it('на пустом входе возвращает пустой список', () => {
    expect(normalizeIdeas(undefined)).toEqual([]);
    expect(normalizeIdeas(null)).toEqual([]);
    expect(normalizeIdeas([])).toEqual([]);
  });

  it('выкидывает эхо служебных секций промпта из сохранённой книги', () => {
    expect(
      normalizeIdeas([
        'Маяк гаснет',
        '[ОБЪЁМ]',
        'Целевой объём: 800–1600 слов.',
        'Не сжимай сцену до пересказа.',
      ])
    ).toEqual(['Маяк гаснет']);
  });
});

describe('sourceChapterFor', () => {
  it('источник — предыдущая глава в порядке книги', () => {
    const book = makeBook({
      chapters: [
        makeChapter({ id: 'c1', number: 1 }),
        makeChapter({ id: 'c2', number: 2 }),
      ],
    });

    expect(sourceChapterFor(book, 2)?.id).toBe('c1');
    expect(sourceChapterFor(book, 1)).toBeNull();
    expect(sourceChapterFor(null, 2)).toBeNull();
  });

  it('в сборнике идеи другого рассказа не подхватываются', () => {
    const book = makeBook({
      kind: 'collection',
      stories: [
        { id: 'story-a', title: 'Первый рассказ' },
        { id: 'story-b', title: 'Второй рассказ' },
      ],
      chapters: [
        makeChapter({ id: 'a1', number: 1, storyId: 'story-a' }),
        makeChapter({ id: 'b1', number: 2, storyId: 'story-b' }),
        makeChapter({ id: 'b2', number: 3, storyId: 'story-b' }),
      ],
    });

    expect(sourceChapterFor(book, 3)?.id).toBe('b1');
    // Граница рассказов: у первой главы нового рассказа источника нет.
    expect(sourceChapterFor(book, 2)).toBeNull();
  });
});

describe('ideasForWork / ideasInWorkFor', () => {
  const book = makeBook({
    chapters: [
      makeChapter({
        id: 'c1',
        number: 1,
        continuationSuggestions: ['Осмотреть подвал', 'Найти дневник'],
        ideasInWork: ['Осмотреть подвал'],
      }),
      makeChapter({ id: 'c2', number: 2 }),
    ],
  });

  it('предлагает в работу все идеи источника с признаком источника', () => {
    const prepared = ideasForWork(book, 2);
    expect(prepared?.sourceChapter.id).toBe('c1');
    expect(prepared?.ideas).toEqual([
      { text: 'Осмотреть подвал', author: false },
      { text: 'Найти дневник', author: false },
    ]);
  });

  it('своя идея автора встаёт в тот же список и помечается', () => {
    const own = makeBook({
      chapters: [
        makeChapter({
          id: 'c1',
          number: 1,
          continuationSuggestions: ['Осмотреть подвал'],
          authorIdeas: ['  Позвать сестру  ', 'Осмотреть подвал'],
        }),
        makeChapter({ id: 'c2', number: 2 }),
      ],
    });

    expect(ideaSourcesOf(own.chapters[0])).toEqual([
      { text: 'Осмотреть подвал', author: false },
      { text: 'Позвать сестру', author: true },
    ]);
    expect(ideasForWork(own, 2)?.ideas).toHaveLength(2);
  });

  it('отдаёт уже выбранные в работу идеи', () => {
    expect(ideasInWorkFor(book, 2)?.ideas).toEqual(['Осмотреть подвал']);
    expect(ideasInWorkFor(book, 1)).toBeNull();
  });

  it('без идей источника паузы нет — `null`', () => {
    const empty = makeBook({
      chapters: [makeChapter({ id: 'c1', number: 1 }), makeChapter({ id: 'c2', number: 2 })],
    });
    expect(ideasForWork(empty, 2)).toBeNull();
    expect(ideasInWorkFor(empty, 2)).toBeNull();
  });
});

describe('bridgeCandidates', () => {
  const prev = makeChapter({
    id: 'c1',
    number: 1,
    summary: 'Герой нашёл письмо.',
    continuationSuggestions: ['Осмотреть подвал', 'Найти дневник'],
    ideasInWork: ['1. осмотреть ПОДВАЛ'],
  });

  it('переданные в работу ориентиры исключены из выбора и помечены', () => {
    const bridge = bridgeCandidates(prev);

    // Регистр и маркеры списка не важны: «1. осмотреть ПОДВАЛ» = «Осмотреть подвал».
    expect(bridge.carried).toEqual(['Осмотреть подвал']);
    expect(bridge.ideas).toEqual(['Найти дневник']);
  });

  it('явный набор «в работе» сильнее поля главы', () => {
    const bridge = bridgeCandidates(prev, new Set(['Найти дневник']));

    expect(bridge.carried).toEqual(['Найти дневник']);
    expect(bridge.ideas).toEqual(['Осмотреть подвал']);
  });

  it('итог прошлой главы — отдельный флаг, а не ориентир', () => {
    expect(bridgeCandidates(prev).summaryAvailable).toBe(true);
    expect(bridgeCandidates(makeChapter({ id: 'x', number: 1 })).summaryAvailable).toBe(false);
  });
});

describe('buildIdeasInWorkBlock', () => {
  it('собирает нумерованный блок с номером главы-источника', () => {
    const block = buildIdeasInWorkBlock(['Осмотреть подвал', 'Найти дневник'], 1);

    expect(block).toContain('[ИДЕИ В РАБОТУ (из главы 1)]');
    expect(block).toContain('1. Осмотреть подвал');
    expect(block).toContain('2. Найти дневник');
    expect(block).toContain('не вводи факты, противоречащие Библии');
  });

  it('на пустом списке не пишет даже заголовок', () => {
    expect(buildIdeasInWorkBlock([], 1)).toBe('');
  });
});

describe('ideasBlockFor', () => {
  it('берёт блок из `ideasInWork` главы-источника', () => {
    const book = makeBook({
      chapters: [
        makeChapter({ id: 'c1', number: 4, ideasInWork: ['Вернуть письмо'] }),
        makeChapter({ id: 'c2', number: 5 }),
      ],
    });

    expect(ideasBlockFor(book, 5)).toContain('[ИДЕИ В РАБОТУ (из главы 4)]');
    expect(ideasBlockFor(book, 5)).toContain('Вернуть письмо');
    // У первой главы книги блока нет: источника не существует.
    expect(ideasBlockFor(book, 4)).toBe('');
  });
});
