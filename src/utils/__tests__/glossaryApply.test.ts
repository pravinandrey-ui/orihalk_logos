import { describe, it, expect } from 'vitest';
import {
  applyTermFootnote,
  countTermUses,
  countTermsUsage,
  describeTermUse,
  findFirstTermUse,
  paragraphIndexAt,
} from '../glossaryApply';
import type { Book, Chapter } from '../../types/book';
import type { BookTerm } from '../../types/glossary';

function chapter(id: string, number: number, title: string, content: string): Chapter {
  return {
    id,
    number,
    title,
    plan: '',
    content,
    entitiesChanged: [],
    contentHistory: [],
    wordCount: 0,
  };
}

function term(id: string, value: string): BookTerm {
  return { id, term: value, definition: `${value} — расшифровка`, kind: 'abbr' };
}

function makeBook(chapters: Chapter[]): Book {
  return {
    id: 'book-1',
    title: 'Чёрный маяк',
    genre: 'Мистика',
    synopsis: '',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('countTermUses', () => {
  it('считает без учёта регистра по всем главам', () => {
    const chapters = [
      chapter('a', 1, 'Раз', 'АК и ак, ещё Академический комитет'),
      chapter('b', 2, 'Два', 'АК'),
    ];
    // «АК», «ак» и «Академический» — три вхождения, плюс одно в другой главе.
    expect(countTermUses(chapters, 'ак')).toBe(4);
  });

  it('не находит термин в пустом тексте', () => {
    expect(countTermUses([chapter('a', 1, 'Раз', '')], 'АК')).toBe(0);
    expect(countTermUses([chapter('a', 1, 'Раз', 'текст')], '   ')).toBe(0);
  });
});

describe('countTermsUsage', () => {
  it('считает все термины за один проход', () => {
    const terms = [term('t1', 'АК'), term('t2', 'Кризис')];
    const chapters = [
      chapter('a', 1, 'Раз', 'АК и кризис'),
      chapter('b', 2, 'Два', 'КРИЗИС'),
    ];
    expect(countTermsUsage(chapters, terms)).toEqual({ t1: 1, t2: 2 });
  });

  it('даёт ноль для термина, которого нет в тексте, и для пустого словаря', () => {
    const chapters = [chapter('a', 1, 'Раз', 'АК')];
    expect(countTermsUsage(chapters, [term('t1', 'АК'), term('t2', 'Флот')])).toEqual({
      t1: 1,
      t2: 0,
    });
    expect(countTermsUsage(chapters, [])).toEqual({});
  });
});

describe('findFirstTermUse', () => {
  it('находит первое употребление по порядку глав', () => {
    const book = makeBook([
      chapter('a', 1, 'Маяк', 'Без термина.'),
      chapter('b', 2, 'Шторм', 'Первая строка.\n\nТут АК и снова АК.'),
    ]);
    const use = findFirstTermUse(book, 'ак');
    expect(use).not.toBeNull();
    expect(use?.chapterId).toBe('b');
    expect(use?.chapterNumber).toBe(2);
    expect(use?.paragraph).toBe(1);
  });

  it('возвращает null, если термин не встречается', () => {
    expect(findFirstTermUse(makeBook([chapter('a', 1, 'Раз', 'текст')]), 'Флот')).toBeNull();
    expect(findFirstTermUse(makeBook([chapter('a', 1, 'Раз', 'текст')]), '  ')).toBeNull();
  });
});

describe('paragraphIndexAt', () => {
  it('считает абзацы по пустым строкам', () => {
    const text = 'Раз\n\nДва\n\nТри';
    expect(paragraphIndexAt(text, 0)).toBe(0);
    expect(paragraphIndexAt(text, text.indexOf('Два'))).toBe(1);
    expect(paragraphIndexAt(text, text.indexOf('Три'))).toBe(2);
  });
});

describe('applyTermFootnote', () => {
  it('ставит метку за словом и определение в конце главы', () => {
    const content = 'Академический Комитет заседал.';
    const use = { index: content.indexOf('Академический') };
    const result = applyTermFootnote(content, use, 'Академический', 'Высший орган магов.');

    expect(result.value).toContain('Академический[^1] Комитет');
    expect(result.value).toContain('\n\n[^1]: Высший орган магов.');
    // Выделение — на текст сноски: автор видит, что легло в главу.
    expect(result.value.slice(result.selectionStart, result.selectionEnd)).toBe(
      'Высший орган магов.'
    );
  });

  it('нумерует сноску после существующих', () => {
    const content = 'Текст[^1].\n\n[^1]: старая\n\nТут АК.';
    const use = { index: content.indexOf('АК') };
    const result = applyTermFootnote(content, use, 'АК', 'Академический комитет');
    expect(result.value).toContain('АК[^2]');
    expect(result.value).toContain('[^2]: Академический комитет');
  });
});

describe('describeTermUse', () => {
  it('подписывает место: глава, название и номер абзаца', () => {
    expect(
      describeTermUse({
        chapterId: 'a',
        chapterNumber: 3,
        chapterTitle: 'Имя',
        paragraph: 1,
        index: 0,
      })
    ).toBe('глава 3 «Имя», абзац 2');
  });

  it('обходится без названия, если его нет', () => {
    expect(
      describeTermUse({
        chapterId: 'a',
        chapterNumber: 1,
        chapterTitle: '',
        paragraph: 0,
        index: 0,
      })
    ).toBe('глава 1, абзац 1');
  });
});
