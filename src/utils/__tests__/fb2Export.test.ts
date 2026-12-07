import { describe, it, expect } from 'vitest';
import { buildFb2, escapeXml, fb2Genre } from '../fb2Export';
import type { Book } from '../../types/book';

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Чёрный маяк',
    genre: 'Мистический детектив',
    synopsis: 'Смотритель исчезает в шторм.',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [
      {
        id: 'ch-1',
        number: 1,
        title: 'Маяк',
        plan: '',
        content: 'Первый абзац.\n\nВторой абзац.',
        entitiesChanged: [],
        contentHistory: [],
        wordCount: 4,
      },
    ],
    createdAt: Date.UTC(2026, 0, 2),
    updatedAt: 1,
    ...overrides,
  };
}

describe('fb2Genre', () => {
  it('маппит жанр по ключевым словам', () => {
    expect(fb2Genre('Мистический детектив')).toBe('detective');
    expect(fb2Genre('Тёмное фэнтези')).toBe('fantasy');
    expect(fb2Genre('Космическая фантастика')).toBe('sf_space');
  });

  it('даёт prose_contemporary как фолбэк', () => {
    expect(fb2Genre('')).toBe('prose_contemporary');
    expect(fb2Genre('Нечто неведомое')).toBe('prose_contemporary');
  });
});

describe('escapeXml', () => {
  it('экранирует спецсимволы XML', () => {
    expect(escapeXml('a & b < c > d " e')).toBe('a &amp; b &lt; c &gt; d &quot; e');
  });

  it('удаляет управляющие символы, запрещённые в XML 1.0', () => {
    expect(escapeXml('Т\u0001ек\u0008ст\u001f')).toBe('Текст');
  });
});

describe('buildFb2', () => {
  it('собирает валидный XML-заголовок и описание', () => {
    const xml = buildFb2(makeBook());

    expect(xml.startsWith('<?xml version="1.0" encoding="utf-8"?>')).toBe(true);
    expect(xml).toContain('<FictionBook');
    expect(xml).toContain('<book-title>Чёрный маяк</book-title>');
    expect(xml).toContain('<genre>detective</genre>');
    expect(xml).toContain('<annotation>');
    expect(xml).toContain('</FictionBook>');
  });

  it('делает секцию на каждую главу и разбивает текст по пустым строкам', () => {
    const xml = buildFb2(
      makeBook({
        chapters: [
          { ...makeBook().chapters[0], id: 'a', title: 'Раз', content: 'A1\n\nA2' },
          { ...makeBook().chapters[0], id: 'b', title: 'Два', content: 'B1' },
        ],
      })
    );

    expect(xml.match(/<section>/g)).toHaveLength(2);
    expect(xml).toContain('<title><p>Раз</p></title>');
    expect(xml).toContain('<p>A1</p>');
    expect(xml).toContain('<p>A2</p>');
  });

  it('экранирует текст названия и глав', () => {
    const xml = buildFb2(
      makeBook({
        title: 'A & B <C>',
        chapters: [{ ...makeBook().chapters[0], title: '"Цитата"', content: 'x < y & z' }],
      })
    );

    expect(xml).toContain('<book-title>A &amp; B &lt;C&gt;</book-title>');
    expect(xml).toContain('<p>x &lt; y &amp; z</p>');
    expect(xml).not.toContain('<C>');
  });

  it('собирает книгу без глав с заглушкой', () => {
    const xml = buildFb2(makeBook({ chapters: [] }));
    expect(xml.match(/<section>/g)).toHaveLength(1);
    expect(xml).toContain('Текст главы не написан.');
  });
});

describe('buildFb2: разметка, сноски, эпиграф и словарь', () => {
  const chapterWith = (content: string, extraFields: Record<string, unknown> = {}) => ({
    ...makeBook().chapters[0],
    content,
    ...extraFields,
  });

  it('превращает марки в теги FB2 и не оставляет звёздочек', () => {
    const xml = buildFb2(
      makeBook({
        chapters: [chapterWith('**жирный** и *курсив* и __низ__', {})],
      })
    );
    expect(xml).toContain('<strong>жирный</strong>');
    expect(xml).toContain('<emphasis>курсив</emphasis>');
    expect(xml).toContain('<style name="underline">низ</style>');
    expect(xml).not.toContain('**');
    expect(xml).not.toContain('__');
  });

  it('цитата становится cite, список — абзацами с тире, разрыв — empty-line', () => {
    const xml = buildFb2(
      makeBook({ chapters: [chapterWith('> цитата\n\n• пункт\n\n* * *', {})] })
    );
    expect(xml).toContain('<cite>');
    expect(xml).toContain('<p>— пункт</p>');
    expect(xml).toContain('<empty-line />');
    expect(xml).not.toContain('• ');
  });

  it('сноска — кликабельная ссылка и отдельное тело примечаний', () => {
    const xml = buildFb2(
      makeBook({ chapters: [chapterWith('Тут АК[^1].\n\n[^1]: Академический комитет', {})] })
    );
    expect(xml).toContain('<a l:href="#note-1" type="note">1</a>');
    expect(xml).toContain('<body name="notes">');
    expect(xml).toContain('<section id="note-1">');
    expect(xml).toContain('Академический комитет');
    expect(xml).not.toContain('[^1]');
  });

  it('перенумеровывает сноски: дыр «1, 3» в читалке нет', () => {
    const xml = buildFb2(
      makeBook({
        chapters: [chapterWith('Раз[^1] и три[^3].\n\n[^1]: первая\n[^3]: третья', {})],
      })
    );
    expect(xml).toContain('type="note">2</a>');
    expect(xml).toContain('<section id="note-2">');
    expect(xml).not.toContain('note-3');
  });

  it('сноски разных глав не дают дублей XML-id', () => {
    const xml = buildFb2(
      makeBook({
        chapters: [
          chapterWith('Первая[^1].\n\n[^1]: первая сноска', { id: 'ch-1' }),
          chapterWith('Вторая[^1].\n\n[^1]: вторая сноска', { id: 'ch-2' }),
        ],
      })
    );
    // По-главная нумерация «1, 1» стала сквозной «1, 2» — id уникальны.
    expect(xml).toContain('<section id="note-1">');
    expect(xml).toContain('<section id="note-2">');
    expect(xml).toContain('type="note">2</a>');
    expect(xml.match(/id="note-1"/g)).toHaveLength(1);
  });

  it('эпиграф главы уходит в epigraph с подписью', () => {
    const xml = buildFb2(
      makeBook({
        chapters: [
          chapterWith('Текст', { epigraph: { text: 'Маяк светит.', source: 'Старая карта' } }),
        ],
      })
    );
    expect(xml).toContain('<epigraph>');
    expect(xml).toContain('<p>Маяк светит.</p>');
    expect(xml).toContain('<text-author>Старая карта</text-author>');
  });

  it('словарь — только при непустом terms', () => {
    const withoutTerms = buildFb2(makeBook());
    expect(withoutTerms).not.toContain('<body name="glossary">');

    const withTerms = buildFb2(
      makeBook({ terms: [{ id: 't1', term: 'АК', definition: 'Академический комитет', kind: 'abbr' }] })
    );
    expect(withTerms).toContain('<body name="glossary">');
    expect(withTerms).toContain('<p>Академический комитет</p>');
  });
});
