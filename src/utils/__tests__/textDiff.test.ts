import { describe, it, expect } from 'vitest';
import { diffLines, diffStats, diffWords, tokenizeLines, tokenizeWords } from '../textDiff';
import type { DiffToken } from '../textDiff';

/** Склейка выбранных типов токенов — проверка инварианта полноты. */
const join = (tokens: DiffToken[], types: DiffToken['type'][]): string =>
  tokens
    .filter(token => types.includes(token.type))
    .map(token => token.text)
    .join('');

describe('tokenizeWords', () => {
  it('сохраняет текст целиком при склейке', () => {
    const text = 'Привет, мир!  \nВторая строка.';
    expect(tokenizeWords(text).join('')).toBe(text);
  });

  it('возвращает пустой массив для пустой строки', () => {
    expect(tokenizeWords('')).toEqual([]);
  });
});

describe('tokenizeLines / diffLines', () => {
  it('склейка строковых токенов воспроизводит текст целиком', () => {
    const text = 'первая\n\nвторая\nтретья';
    expect(tokenizeLines(text).join('')).toBe(text);
    expect(tokenizeLines('')).toEqual([]);
  });

  it('инвариант полноты: equal+del = a, equal+add = b', () => {
    const a = '{{system}}\n\n==========\n\n{{user}}';
    const b = '{{system}}\n\n===\n\n{{user}}\n\nОтветь только JSON.';

    const tokens = diffLines(a, b);
    expect(join(tokens, ['equal', 'del'])).toBe(a);
    expect(join(tokens, ['equal', 'add'])).toBe(b);
  });

  it('одинаковые тексты дают один equal-токен', () => {
    expect(diffLines('A\nB', 'A\nB')).toEqual([{ type: 'equal', text: 'A\nB' }]);
  });

  it('чистая вставка строки помечается как add', () => {
    const tokens = diffLines('A\nB', 'A\nNEW\nB');
    expect(tokens.some(token => token.type === 'add' && token.text === 'NEW\n')).toBe(true);
    expect(join(tokens, ['equal', 'del'])).toBe('A\nB');
  });

  it('пустые входы обрабатываются без ошибок', () => {
    expect(diffLines('', '')).toEqual([]);
    expect(diffLines('', 'X')).toEqual([{ type: 'add', text: 'X' }]);
    expect(diffLines('X', '')).toEqual([{ type: 'del', text: 'X' }]);
  });
});

describe('diffWords', () => {
  it('одинаковые тексты дают один equal-токен', () => {
    const tokens = diffWords('Маяк погас.', 'Маяк погас.');
    expect(tokens).toEqual([{ type: 'equal', text: 'Маяк погас.' }]);
  });

  it('чистое добавление помечается как add', () => {
    const tokens = diffWords('Маяк погас.', 'Маяк снова погас.');
    expect(tokens.some(token => token.type === 'add' && token.text.includes('снова'))).toBe(true);
    expect(diffStats(tokens)).toEqual({ added: 1, removed: 0 });
  });

  it('чистое удаление помечается как del', () => {
    const tokens = diffWords('Маяк снова погас.', 'Маяк погас.');
    expect(tokens.some(token => token.type === 'del' && token.text.includes('снова'))).toBe(true);
    expect(diffStats(tokens)).toEqual({ added: 0, removed: 1 });
  });

  it('замена слова даёт и удаление, и вставку', () => {
    const tokens = diffWords('Старый текст главы.', 'Текущий текст главы.');
    expect(diffStats(tokens)).toEqual({ added: 1, removed: 1 });
    expect(join(tokens, ['equal', 'del'])).toBe('Старый текст главы.');
    expect(join(tokens, ['equal', 'add'])).toBe('Текущий текст главы.');
  });

  it('полнота сохраняется на длинном тексте с несколькими правками', () => {
    const before = 'Виктор вошёл в подвал маяка. Там пахло солью и ржавчиной. Свет фонаря дрожал.';
    const after = 'Виктор вошёл в подвал маяка. Там пахло солью, гарью и ржавчиной. Свет фонаря дрожал во тьме.';

    const tokens = diffWords(before, after);
    expect(join(tokens, ['equal', 'add'])).toBe(after);
    expect(join(tokens, ['equal', 'del'])).toBe(before);
  });

  it('пустые входы обрабатываются без ошибок', () => {
    expect(diffWords('', '')).toEqual([]);
    expect(diffWords('', 'Новый текст.')).toEqual([{ type: 'add', text: 'Новый текст.' }]);
    expect(diffWords('Старый текст.', '')).toEqual([{ type: 'del', text: 'Старый текст.' }]);
  });

  it('порядок токенов сохраняется: equal+del и equal+add воспроизводят входы', () => {
    const before = 'А\n\nБ\n\nВ';
    const after = 'А\n\nГ\n\nВ';

    const tokens = diffWords(before, after);
    expect(join(tokens, ['equal', 'del'])).toBe(before);
    expect(join(tokens, ['equal', 'add'])).toBe(after);
  });

  it('большой полностью переписанный текст не срывается в бесконечность', () => {
    const before = Array.from({ length: 3000 }, (_, i) => `слово${i}`).join(' ');
    const after = Array.from({ length: 3000 }, (_, i) => `иное${i}`).join(' ');

    const tokens = diffWords(before, after);
    expect(join(tokens, ['equal', 'del'])).toBe(before);
    expect(join(tokens, ['equal', 'add'])).toBe(after);
  });

  it('при равной длине LCS сначала идут удаления', () => {
    expect(diffWords('А', 'Г')).toEqual([
      { type: 'del', text: 'А' },
      { type: 'add', text: 'Г' },
    ]);
    const firstChange = diffWords('А Б В', 'Г Д Е').find(token => token.type !== 'equal');
    expect(firstChange?.type).toBe('del');
  });

  it('инвариант полноты держится на случайных массивах токенов', () => {
    let seed = 42;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const alphabet = ['a', 'b', 'c', ' ', '\n', 'слово', 'другое'];
    for (let round = 0; round < 60; round += 1) {
      const make = () =>
        Array.from({ length: 1 + Math.floor(random() * 30) }, () => alphabet[Math.floor(random() * alphabet.length)]);
      const before = make().join('');
      const after = make().join('');
      const tokens = diffWords(before, after);
      expect(join(tokens, ['equal', 'del'])).toBe(before);
      expect(join(tokens, ['equal', 'add'])).toBe(after);
      // Внутри серии изменений не может быть вставки перед удалением.
      let seenAdd = false;
      for (const token of tokens) {
        if (token.type === 'equal') seenAdd = false;
        else if (token.type === 'add') seenAdd = true;
        else if (seenAdd && token.type === 'del') {
          throw new Error('удаление после вставки в одной серии изменений');
        }
      }
    }
  });
});

describe('diffStats', () => {
  it('не считает пунктуацию и пробелы словами', () => {
    expect(diffStats([{ type: 'add', text: ' — ' }])).toEqual({ added: 0, removed: 0 });
    expect(diffStats([{ type: 'del', text: 'привет, мир!' }])).toEqual({ added: 0, removed: 2 });
  });
});
