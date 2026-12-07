import { describe, it, expect } from 'vitest';
import {
  arrayOf,
  boolish,
  clampedNumber,
  coerceBoolean,
  coerceEnum,
  coerceNumber,
  enumOf,
  optionalEnumOf,
  optionalNumber,
  stringArray,
  toFiniteNumber,
  toStringArray,
} from '../schemaCoercion';
import { z } from 'zod';

const statuses = ['active', 'deceased', 'lost'] as const;

describe('toStringArray: строка → массив', () => {
  it('режет строку по запятым, точке с запятой и переводу строки', () => {
    expect(toStringArray('меч, плащ')).toEqual(['меч', 'плащ']);
    expect(toStringArray('меч; плащ')).toEqual(['меч', 'плащ']);
    expect(toStringArray('меч | плащ')).toEqual(['меч', 'плащ']);
    expect(toStringArray('меч\nплащ')).toEqual(['меч', 'плащ']);
  });

  it('убирает пробелы и пустые куски', () => {
    expect(toStringArray('  меч ,, плащ  ')).toEqual(['меч', 'плащ']);
    expect(toStringArray('   ')).toEqual([]);
  });

  it('число превращает в одну строку, null/undefined — в пустой список', () => {
    expect(toStringArray(7)).toEqual(['7']);
    expect(toStringArray(null)).toEqual([]);
    expect(toStringArray(undefined)).toEqual([]);
  });

  it('массив фильтрует не-строки и обрезает пробелы', () => {
    expect(toStringArray(['меч', 3, null, ' плащ '])).toEqual(['меч', '3', 'плащ']);
  });

  it('строковый массив в схеме никогда не падает на строке', () => {
    const schema = stringArray();
    expect(schema.parse('меч, плащ')).toEqual(['меч', 'плащ']);
    expect(schema.parse(undefined)).toEqual([]);
    expect(schema.parse(['меч'])).toEqual(['меч']);
  });
});

describe('coerceEnum: статусы и синонимы', () => {
  it('приводит латинские статусы в любом регистре', () => {
    expect(coerceEnum('Deceased', statuses, 'active')).toBe('deceased');
    expect(coerceEnum('  active  ', statuses, 'active')).toBe('active');
  });

  it('понимает русские синонимы', () => {
    expect(coerceEnum('погиб', statuses, 'active')).toBe('deceased');
    expect(coerceEnum('мёртв', statuses, 'active')).toBe('deceased');
    expect(coerceEnum('потерян', statuses, 'active')).toBe('lost');
    expect(coerceEnum('завершена', ['planned', 'in_progress', 'resolved', 'abandoned'], 'planned')).toBe(
      'resolved'
    );
    expect(coerceEnum('в процессе', ['planned', 'in_progress', 'resolved', 'abandoned'], 'planned')).toBe(
      'in_progress'
    );
    expect(coerceEnum('заброшена', ['planned', 'in_progress', 'resolved', 'abandoned'], 'planned')).toBe(
      'abandoned'
    );
  });

  it('неизвестное значение даёт fallback', () => {
    expect(coerceEnum('какой-то статус', statuses, 'active')).toBe('active');
    expect(coerceEnum(undefined, statuses, 'active')).toBe('active');
    expect(coerceEnum(42, statuses, 'active')).toBe('active');
  });

  it('enumOf внутри схемы подставляет fallback и отдаёт валидное значение', () => {
    const schema = enumOf(statuses, 'active');
    expect(schema.parse('Deceased')).toBe('deceased');
    expect(schema.parse(undefined)).toBe('active');
    expect(schema.parse('чушь')).toBe('active');
  });

  it('optionalEnumOf отличает «поле не задано» от «статус стал active»', () => {
    const schema = optionalEnumOf(statuses);
    expect(schema.parse('Deceased')).toBe('deceased');
    expect(schema.parse(undefined)).toBeUndefined();
    expect(schema.parse('')).toBeUndefined();
    expect(schema.parse('несуществующий')).toBeUndefined();
  });

  it('importance понимает «Главный»', () => {
    const schema = enumOf(['main', 'minor'] as const, 'minor');
    expect(schema.parse('Главный')).toBe('main');
    expect(schema.parse('второстепенный')).toBe('minor');
    expect(schema.parse(undefined)).toBe('minor');
  });
});

describe('coerceNumber: строковое число и clamp', () => {
  it('читает строку и обрезает диапазон', () => {
    expect(coerceNumber('3', -5, 5, 0)).toBe(3);
    expect(coerceNumber('-7', -5, 5, 0)).toBe(-5);
    expect(coerceNumber('12', -5, 5, 0)).toBe(5);
    expect(coerceNumber(' 4,5 ', 1, 10, 7)).toBe(4.5);
  });

  it('нечисло и NaN дают fallback', () => {
    expect(coerceNumber('abc', 0, 100, 100)).toBe(100);
    expect(coerceNumber(NaN, 0, 100, 42)).toBe(42);
    expect(coerceNumber(undefined, 0, 100, 42)).toBe(42);
  });

  it('clampedNumber работает в схеме', () => {
    const schema = clampedNumber(-5, 5, 0);
    expect(schema.parse('3')).toBe(3);
    expect(schema.parse(undefined)).toBe(0);
  });

  it('optionalNumber сохраняет отсутствие значения', () => {
    const schema = optionalNumber();
    expect(schema.parse('4')).toBe(4);
    expect(schema.parse(undefined)).toBeUndefined();
    expect(schema.parse('нет')).toBeUndefined();
  });

  it('toFiniteNumber отбрасывает мусор', () => {
    expect(toFiniteNumber('2')).toBe(2);
    expect(toFiniteNumber('')).toBeUndefined();
    expect(toFiniteNumber(null)).toBeUndefined();
    expect(toFiniteNumber(Infinity)).toBeUndefined();
  });
});

describe('boolish: булево из строки', () => {
  it('понимает «true»/«да»/«1»', () => {
    expect(coerceBoolean('true', false)).toBe(true);
    expect(coerceBoolean('да', false)).toBe(true);
    expect(coerceBoolean('1', false)).toBe(true);
    expect(coerceBoolean('false', true)).toBe(false);
    expect(coerceBoolean('нет', true)).toBe(false);
  });

  it('неясное значение даёт fallback', () => {
    expect(coerceBoolean('может быть', false)).toBe(false);
    expect(coerceBoolean(undefined, true)).toBe(true);
  });

  it('boolish работает в схеме', () => {
    const schema = boolish(false);
    expect(schema.parse('да')).toBe(true);
    expect(schema.parse(undefined)).toBe(false);
  });
});

describe('arrayOf: одиночный объект → массив', () => {
  const item = z.object({ name: z.string().min(1) });

  it('оборачивает одиночный объект в массив', () => {
    expect(arrayOf(item).parse({ name: 'Ирис' })).toEqual([{ name: 'Ирис' }]);
  });

  it('массив оставляет как есть, null/undefined дают пустой список', () => {
    expect(arrayOf(item).parse([{ name: 'Ирис' }, { name: 'Виктор' }])).toHaveLength(2);
    expect(arrayOf(item).parse(null)).toEqual([]);
    expect(arrayOf(item).parse(undefined)).toEqual([]);
  });
});
