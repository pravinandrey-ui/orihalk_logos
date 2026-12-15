import { describe, expect, it } from 'vitest';
import { performance } from 'node:perf_hooks';
import { excludeStructuralMatches, findMatches } from '../textSearch';
import { renumberFootnotes } from '../footnotes';
import { checkCanon } from '../canonGate';
import { parseEditorMarkup, stripEditorMarkup } from '../editorMarkup';
import { parseMarkupBlocks } from '../markupBlocks';
import { makeBook, makeChapter } from '../../test/factories/book';
import type { Character } from '../../types/entities';

/**
 * R9: регрессионные проверки чистых операций, которые проверялись профилем.
 *
 * Тесты держат два свойства: семантика не изменилась (сравнение с наивным
 * эталоном/ожидаемыми замечаниями) и квадратичные/многократные проходы не
 * вернулись вместе с замедлением на больших главах и большой Библии.
 */

const STRUCTURAL_RE = /!\[\[[^\]]*\]\]|\[\[[^\]]*\]\]|\[\^\d+\]/g;

function naiveExclude(text: string, matches: Array<{ start: number; end: number }>) {
  const ranges = Array.from(text.matchAll(STRUCTURAL_RE), match => {
    const start = match.index ?? 0;
    return { start, end: start + match[0].length };
  });
  return matches.filter(
    match => !ranges.some(range => match.start < range.end && match.end > range.start)
  );
}

describe('excludeStructuralMatches: линейный проход', () => {
  it('не исключает совпадения на границе маркера и сохраняет порядок входа', () => {
    const text = 'маяк ![[img:a|Маяк]] маяк [^1] маяк';
    // Нарочно неотсортированный список: функция обязана работать и так.
    const matches = [
      { start: text.lastIndexOf('маяк'), end: text.lastIndexOf('маяк') + 4 },
      { start: 0, end: 4 },
      { start: text.indexOf('Маяк'), end: text.indexOf('Маяк') + 4 },
    ];
    expect(excludeStructuralMatches(text, matches)).toEqual([
      { start: text.lastIndexOf('маяк'), end: text.lastIndexOf('маяк') + 4 },
      { start: 0, end: 4 },
    ]);
    expect(excludeStructuralMatches(text, [{ start: 0, end: 4 }])).toEqual([
      { start: 0, end: 4 },
    ]);
    // Совпадение, заканчивающееся ровно перед маркером, не пересекается с ним.
    const before = 'маяк![[img:a|Маяк]]';
    expect(
      excludeStructuralMatches(before, [{ start: 0, end: 4 }])
    ).toEqual([{ start: 0, end: 4 }]);
  });

  it('совпадает с наивным фильтром на детерминированной выборке', () => {
    let state = 12345;
    const rand = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 0x100000000;
    };
    const pieces = ['маяк', ' ', 'свет', ' ![[img:a|маяк]] ', ' [[система]] ', ' [^1] ', '\n'];
    for (let round = 0; round < 40; round += 1) {
      let text = '';
      for (let i = 0; i < 60; i += 1) {
        text += pieces[Math.floor(rand() * pieces.length)];
      }
      const query = ['маяк', 'свет', 'img', 'система', '1'][round % 5];
      const matches = findMatches(text, query);
      expect(excludeStructuralMatches(text, matches)).toEqual(naiveExclude(text, matches));
    }
  });

  it('8000 совпадений × 8000 маркеров не дают квадратичного времени', () => {
    const tokenCount = 8000;
    const tokens = Array.from({ length: tokenCount }, (_, index) => `[^${index + 1}]`);
    const text = Array.from(
      { length: tokenCount },
      (_, index) => `маяк ${tokens[index]}`
    ).join(' ');
    const matches = findMatches(text, 'маяк');
    expect(matches).toHaveLength(tokenCount);
    // Прогрев JIT.
    excludeStructuralMatches(text, matches);
    const started = performance.now();
    const result = excludeStructuralMatches(text, matches);
    const elapsed = performance.now() - started;
    expect(result).toHaveLength(tokenCount);
    // На квадратичном проходе здесь было бы ~140 мс; линейный — меньше 5 мс.
    expect(elapsed).toBeLessThan(50);
  });
});

describe('renumberFootnotes: порядок первого упоминания', () => {
  it('сохраняет уникальность порядка и корректно обрабатывает повторы и сирот', () => {
    const text =
      'Повтор[^5] и ещё[^2], снова[^5].\n\n[^2]: вторая\n[^5]: пятая\n[^9]: сирота';
    const result = renumberFootnotes(text);
    expect(result).toContain('Повтор[^1] и ещё[^2], снова[^1].');
    expect(result).toContain('[^2]: вторая');
    expect(result).toContain('[^1]: пятая');
    expect(result).toContain('[^3]: сирота');
  });

  it('перенумеровывает 3000 сносок без потери порядка', () => {
    const count = 3000;
    const body = Array.from({ length: count }, (_, index) => `Слово${index}[^${count - index}]`).join(
      ' '
    );
    const defs = Array.from(
      { length: count },
      (_, index) => `[^${count - index}]: сноска ${index}`
    ).join('\n');
    const result = renumberFootnotes(`${body}\n\n${defs}`);
    expect(result).toContain('Слово0[^1]');
    expect(result).toContain('Слово2999[^3000]');
    expect(result).toContain(`[^1]: сноска 0`);
    expect(result).toContain(`[^3000]: сноска 2999`);
  });
});

function bigBibleCharacters(count: number): Character[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `char-${index}`,
    name: `Имя${index}`,
    description: 'Персонаж контрольной Библии.',
    status: 'active',
    age: 10 + (index % 40),
    patronymic: 'Иванович',
    grade: `${(index % 11) + 1}-А`,
  }));
}

describe('checkCanon: большая Библия', () => {
  it('находит несовпадения отчества, класса и возраста на большой книге', () => {
    const book = makeBook({
      id: 'canon-big',
      entities: {
        characters: bigBibleCharacters(240),
        locations: [],
        items: [],
        plotLines: [],
      },
      chapters: [makeChapter()],
    });
    const issues = checkCanon(
      'Имя0 Иванович вошёл в класс 6-Б. Имя1 Петрович ушёл. Имя2 пошёл в садик.',
      book
    );
    expect(issues.some(issue => issue.code === 'patronymic-mismatch' && issue.message.includes('Имя1'))).toBe(true);
    expect(issues.some(issue => issue.code === 'class-mismatch')).toBe(true);
    expect(issues.some(issue => issue.code === 'age-context' && issue.message.includes('Имя2'))).toBe(true);
  });

  it('проверяет 240 персонажей на главе в 12 000 слов без сотен проходов по тексту', () => {
    const words = ['маяк', 'свет', 'ветер', 'море', 'берег', 'тень', 'город', 'дорога', 'ночь', 'утро'];
    let state = 7;
    const rand = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 0x100000000;
    };
    const text = Array.from({ length: 1000 }, () =>
      Array.from({ length: 12 }, () => words[Math.floor(rand() * words.length)]).join(' ')
    ).join('\n');
    // Одно упоминание «садика»: проверка обязана остаться точной, но быстрой.
    const withPreschool = `${text}\nИмя5 пошёл в садик.`;
    const book = makeBook({
      id: 'canon-big-perf',
      entities: {
        characters: bigBibleCharacters(240),
        locations: [],
        items: [],
        plotLines: [],
      },
      chapters: [makeChapter()],
    });
    // Прогрев.
    checkCanon(withPreschool, book);
    const started = performance.now();
    const issues = checkCanon(withPreschool, book);
    const elapsed = performance.now() - started;
    expect(issues.some(issue => issue.code === 'age-context' && issue.message.includes('Имя5'))).toBe(true);
    // До оптимизации на этом профиле было ~250 мс (по проходу на персонажа).
    expect(elapsed).toBeLessThan(100);
  });
});

describe('разбор разметки: инварианты на большой главе', () => {
  it('parseEditorMarkup и parseMarkupBlocks сохраняют текст без потерь', () => {
    const lines = Array.from({ length: 400 }, (_, index) => {
      if (index % 40 === 0) return '![[img:a|Подпись]]';
      if (index % 30 === 0) return '* * *';
      if (index % 20 === 0) return `> Цитата ${index} с **жирным** и [^1].`;
      if (index % 17 === 0) return `[[system]] обычный текст ${index}`;
      return `Строка ${index} с *курсивом* и __подчёркиванием__.`;
    });
    const text = `${lines.join('\n')}\n\n[^1]: Пояснение.`;

    const segments = parseEditorMarkup(text);
    expect(segments.map(segment => segment.text).join('')).toBe(text);

    const blocks = parseMarkupBlocks(text, { renumber: true });
    expect(blocks.blocks.length).toBeGreaterThan(40);
    expect(blocks.footnotes.map(note => note.text)).toEqual(['Пояснение.']);
    // Снятие маркеров идёт тем же разбором, что и счётчики объёма.
    const clean = stripEditorMarkup('**Жирный** и *курсив* [[система]] [^1].\n\n[^1]: сноска');
    expect(clean).toBe('Жирный и курсив система .\n\nсноска');
  });
});
