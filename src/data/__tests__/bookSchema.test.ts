import { describe, it, expect } from 'vitest';
import {
  BOOK_SCHEMA_VERSION,
  normalizeBookTerms,
  normalizeEpigraph,
  normalizeLoadedBook,
} from '../bookSchema';
import { makeBook, makeChapter } from '../../test/factories/book';
import { EPIGRAPH_LIMITS } from '../../types/chapter';
import { TERM_LIMITS } from '../../types/glossary';

describe('normalizeEpigraph', () => {
  it('пустой эпиграф — это отсутствие эпиграфа', () => {
    expect(normalizeEpigraph(undefined)).toBeNull();
    expect(normalizeEpigraph({ text: '   \n\n ' })).toBeNull();
  });

  it('схлопывает пустые строки и обрезает пробелы', () => {
    expect(normalizeEpigraph({ text: '  Маяк светит.\r\n\r\n  И гаснет.  ' })).toEqual({
      text: 'Маяк светит.\nИ гаснет.',
    });
  });

  it('держит потолок строк и знаков', () => {
    const lines = Array.from(
      { length: EPIGRAPH_LIMITS.lines + 1 },
      (_, index) => `строка ${index}`
    ).join('\n');
    const epigraph = normalizeEpigraph({ text: lines });
    expect(epigraph?.text.split('\n')).toHaveLength(EPIGRAPH_LIMITS.lines);

    const long = normalizeEpigraph({ text: 'я'.repeat(EPIGRAPH_LIMITS.text + 40) });
    expect(long?.text).toHaveLength(EPIGRAPH_LIMITS.text);
  });

  it('пустая подпись не остаётся в поле', () => {
    expect(normalizeEpigraph({ text: 'Цитата', source: '   ' })).toEqual({ text: 'Цитата' });
    expect(normalizeEpigraph({ text: 'Цитата', source: '  Старая карта ' })).toEqual({
      text: 'Цитата',
      source: 'Старая карта',
    });
  });
});

describe('normalizeLoadedBook: эпиграф', () => {
  it('снимает с главы пустой эпиграф', () => {
    const book = makeBook({ chapters: [makeChapter({ epigraph: { text: '  ' } })] });
    expect(normalizeLoadedBook(book).chapters[0].epigraph).toBeUndefined();
  });

  it('оставляет валидный эпиграф и штампует версию схемы', () => {
    const book = makeBook({ chapters: [makeChapter({ epigraph: { text: 'Маяк светит.' } })] });
    const loaded = normalizeLoadedBook(book);
    expect(loaded.chapters[0].epigraph).toEqual({ text: 'Маяк светит.' });
    expect(loaded.schemaVersion).toBe(BOOK_SCHEMA_VERSION);
  });

  it('книга без словаря не получает поле', () => {
    expect('terms' in normalizeLoadedBook(makeBook())).toBe(false);
  });

  it('игнорированные причины нормализуются: дедуп и только строки', () => {
    const book = makeBook({
      ignoredIssueKeys: ['no-brief||Пока нет замысла', '   ', 'no-brief||Пока нет замысла', 7 as never],
    });
    expect(normalizeLoadedBook(book).ignoredIssueKeys).toEqual(['no-brief||Пока нет замысла']);
  });

  it('старая книга без игнора не получает пустое поле', () => {
    expect('ignoredIssueKeys' in normalizeLoadedBook(makeBook())).toBe(false);
  });

  it('свои идеи автора нормализуются: маркеры, пустые строки, повторы', () => {
    const book = makeBook({
      chapters: [
        makeChapter({
          id: 'c1',
          number: 1,
          authorIdeas: ['  1. Позвать сестру  ', '', 'ПОЗВАТЬ СЕСТРУ', 'Сжечь письмо'],
        }),
      ],
    });
    expect(normalizeLoadedBook(book).chapters[0].authorIdeas).toEqual([
      'Позвать сестру',
      'Сжечь письмо',
    ]);
  });

  it('пустой список своих идей снимает поле целиком', () => {
    const book = makeBook({
      chapters: [makeChapter({ id: 'c1', number: 1, authorIdeas: ['  ', '- '] })],
    });
    expect('authorIdeas' in normalizeLoadedBook(book).chapters[0]).toBe(false);
  });

  it('книга без своих идей не получает поле', () => {
    expect('authorIdeas' in normalizeLoadedBook(makeBook()).chapters[0]).toBe(false);
  });
});

describe('normalizeLoadedBook: цели', () => {
  it('старая цель без режима читается как общий объём', () => {
    const book = makeBook({ writingGoal: { targetChars: 400_000 } as never });
    expect(normalizeLoadedBook(book).writingGoal).toEqual({
      mode: 'total',
      targetChars: 400_000,
    });
  });

  it('новые форматы целей и ручные правки дней сохраняются', () => {
    const book = makeBook({
      writingGoal: {
        mode: 'deadline',
        targetChars: 400_000,
        deadline: '2026-12-31',
        dailyOverrides: { '2026-12-17': 5000 },
      },
    });
    expect(normalizeLoadedBook(book).writingGoal).toEqual({
      mode: 'deadline',
      targetChars: 400_000,
      deadline: '2026-12-31',
      dailyOverrides: { '2026-12-17': 5000 },
    });
  });

  it('битая цель снимается, а книга без целей не получает пустых полей', () => {
    const broken = makeBook({ publicationGoal: { targetChars: -1 } as never });
    expect('publicationGoal' in normalizeLoadedBook(broken)).toBe(false);
    const plain = normalizeLoadedBook(makeBook());
    expect('writingGoal' in plain).toBe(false);
    expect('publicationGoal' in plain).toBe(false);
  });
});

describe('normalizeBookTerms', () => {
  it('дедуп без учёта регистра и отбрасывание незаполненных', () => {
    const terms = normalizeBookTerms([
      { id: 't1', term: ' АК ', definition: 'Академический комитет', kind: 'abbr' },
      { id: 't2', term: 'ак', definition: 'Другое значение', kind: 'term' },
      { id: 't3', term: '  ', definition: 'Без термина', kind: 'term' },
      { id: 't4', term: 'Арка', definition: '   ', kind: 'term' },
    ]);
    expect(terms).toHaveLength(1);
    expect(terms[0]).toMatchObject({
      id: 't1',
      term: 'АК',
      definition: 'Академический комитет',
      kind: 'abbr',
    });
  });

  it('обрезает поля по лимитам и сохраняет номер главы расшифровки', () => {
    const [term] = normalizeBookTerms([
      {
        id: 't1',
        term: 'я'.repeat(TERM_LIMITS.term + 10),
        definition: 'я'.repeat(TERM_LIMITS.definition + 10),
        kind: 'abbr',
        explainedChapter: 3,
      },
    ]);
    expect(term.term).toHaveLength(TERM_LIMITS.term);
    expect(term.definition).toHaveLength(TERM_LIMITS.definition);
    expect(term.explainedChapter).toBe(3);
  });

  it('держит потолок числа терминов', () => {
    const many = Array.from({ length: TERM_LIMITS.count + 5 }, (_, index) => ({
      id: `t${index}`,
      term: `термин ${index}`,
      definition: `значение ${index}`,
      kind: 'term' as const,
    }));
    expect(normalizeBookTerms(many)).toHaveLength(TERM_LIMITS.count);
  });

  it('повторяющийся id не теряет вторую запись', () => {
    const terms = normalizeBookTerms([
      { id: 'same', term: 'АК', definition: 'Академический комитет', kind: 'abbr' },
      { id: 'same', term: 'Арка', definition: 'Арка кризиса', kind: 'term' },
    ]);
    expect(terms).toHaveLength(2);
    expect(terms[0].id).not.toBe(terms[1].id);
  });
});
