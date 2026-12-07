import { describe, it, expect } from 'vitest';
import {
  excludeStructuralMatches,
  findMatches,
  matchLabel,
  normalizeSearchProbe,
  replaceAll,
  replaceMatch,
  replaceMatches,
  splitByMatches,
} from '../textSearch';

describe('findMatches', () => {
  it('ищет без учёта регистра по умолчанию', () => {
    expect(findMatches('Маяк и маяк', 'маяк')).toEqual([
      { start: 0, end: 4 },
      { start: 7, end: 11 },
    ]);
  });

  it('уважает регистр, когда просят', () => {
    expect(findMatches('Маяк и маяк', 'маяк', { caseSensitive: true })).toEqual([
      { start: 7, end: 11 },
    ]);
  });

  it('пустой запрос и пустой текст дают пустой список', () => {
    expect(findMatches('текст', '')).toEqual([]);
    expect(findMatches('', 'текст')).toEqual([]);
  });

  it('ищет как текст, а не как регулярное выражение', () => {
    expect(findMatches('a.b c', '.')).toEqual([{ start: 1, end: 2 }]);
    expect(findMatches('[[сис]]', '[[')).toEqual([{ start: 0, end: 2 }]);
  });
});

/**
 * Запрос в WYSIWYG: в DOM символов `**` не существует, поэтому счётчик и
 * подсветка обязаны считать один и тот же «чистый» запрос.
 */
describe('normalizeSearchProbe', () => {
  it('снимает маркеры жирного, курсива и подчёркивания', () => {
    expect(normalizeSearchProbe('**слово**')).toBe('слово');
    expect(normalizeSearchProbe('*слово*')).toBe('слово');
    expect(normalizeSearchProbe('__слово__')).toBe('слово');
  });

  it('снимает маркер цитаты и системные скобки', () => {
    expect(normalizeSearchProbe('> цитата')).toBe('цитата');
    expect(normalizeSearchProbe('[[система]]')).toBe('система');
  });

  it('не трогает обычный запрос', () => {
    expect(normalizeSearchProbe('маяк')).toBe('маяк');
    expect(normalizeSearchProbe('  маяк  ')).toBe('маяк');
  });

  it('находит в тексте то же, что подсветит: счётчик по очищенному запросу', () => {
    // Так этот текст выглядит в WYSIWYG: маркеров `**` в DOM нет вовсе.
    const domText = 'Он сказал важно и ушёл.';
    expect(findMatches(domText, normalizeSearchProbe('**важно**'))).toEqual([
      { start: 10, end: 15 },
    ]);
    // Исходный запрос с разметкой в таком тексте не находится — именно это и было
    // расхождением счётчика («нет совпадений») и подсветки.
    expect(findMatches(domText, '**важно**')).toEqual([]);
  });
});

describe('splitByMatches', () => {
  it('нарезает строку на обычные и подсвеченные куски', () => {
    const matches = findMatches('Маяк и маяк', 'маяк');
    expect(splitByMatches('Маяк и маяк', matches)).toEqual([
      { text: 'Маяк', match: true, matchIndex: 0 },
      { text: ' и ', match: false },
      { text: 'маяк', match: true, matchIndex: 1 },
    ]);
  });

  it('без совпадений отдаёт один обычный кусок', () => {
    expect(splitByMatches('текст', [])).toEqual([{ text: 'текст', match: false }]);
    expect(splitByMatches('', [])).toEqual([]);
  });
});

describe('matchLabel', () => {
  it('подписывает счётчик и не выходит за диапазон', () => {
    expect(matchLabel(3, 12)).toBe('3 из 12');
    expect(matchLabel(0, 12)).toBe('1 из 12');
    expect(matchLabel(5, 2)).toBe('2 из 2');
    expect(matchLabel(1, 0)).toBe('нет совпадений');
  });
});

describe('replaceAll', () => {
  it('меняет все совпадения и считает замены', () => {
    const result = replaceAll('Маяк и маяк', 'маяк', 'порт');
    expect(result.text).toBe('порт и порт');
    expect(result.count).toBe(2);
  });

  it('при учёте регистра меняет только точные совпадения', () => {
    expect(replaceAll('Маяк и маяк', 'Маяк', 'Порт', { caseSensitive: true })).toEqual({
      text: 'Порт и маяк',
      count: 1,
    });
  });

  it('без совпадений возвращает исходный текст и ноль', () => {
    expect(replaceAll('текст', 'маяк', 'порт')).toEqual({ text: 'текст', count: 0 });
  });
});

describe('replaceMatch', () => {
  it('меняет одно совпадение по номеру', () => {
    const text = 'Маяк и маяк';
    const matches = findMatches(text, 'маяк');
    const result = replaceMatch(text, matches, 1, 'порт');
    expect(result.text).toBe('Маяк и порт');
    expect(result.match).toEqual({ start: 7, end: 11 });
  });

  it('номер вне диапазона не правит текст', () => {
    const text = 'Маяк';
    expect(replaceMatch(text, findMatches(text, 'маяк'), 4, 'порт')).toEqual({
      text,
      match: null,
    });
  });
});

describe('excludeStructuralMatches', () => {
  const text = 'Маяк ![[img:a1|Порт]] светил. [[СИСТЕМА]] Сноска[^1].\n\n[^1]: Тайна.';

  it('не трогает совпадения внутри иллюстрации, системного блока и сноски', () => {
    for (const query of ['img', 'a1', 'Порт', 'СИСТЕМА', '1']) {
      expect(excludeStructuralMatches(text, findMatches(text, query))).toEqual([]);
    }
  });

  it('оставляет обычный текст рядом с маркерами', () => {
    const matches = excludeStructuralMatches(text, findMatches(text, 'Маяк'));
    expect(matches).toHaveLength(1);
    expect(text.slice(matches[0].start, matches[0].end)).toBe('Маяк');
  });

  it('замена по отфильтрованным совпадениям не ломает маркер', () => {
    const matches = excludeStructuralMatches(text, findMatches(text, 'Порт'));
    const result = replaceMatches(text, matches, 'Гавань');
    expect(result.count).toBe(0);
    expect(result.text).toBe(text);
  });
});
