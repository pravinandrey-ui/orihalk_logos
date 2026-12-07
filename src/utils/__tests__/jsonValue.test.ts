import { describe, it, expect } from 'vitest';
import { asArray, asBoolean, asNumber, asRecord, asString, errorMessage, readPath } from '../jsonValue';

describe('jsonValue', () => {
  it('asRecord пропускает только объекты', () => {
    expect(asRecord({ a: 1 })).toEqual({ a: 1 });
    expect(asRecord(null)).toBeNull();
    expect(asRecord([1, 2])).toBeNull();
    expect(asRecord('текст')).toBeNull();
    expect(asRecord(42)).toBeNull();
  });

  it('asArray подменяет не-массив пустым списком', () => {
    expect(asArray([1, 2])).toEqual([1, 2]);
    expect(asArray(null)).toEqual([]);
    expect(asArray({ length: 1 })).toEqual([]);
  });

  it('asString и asNumber отсекают чужие типы', () => {
    expect(asString('ok')).toBe('ok');
    expect(asString(123)).toBe('');
    expect(asString(undefined, 'fallback')).toBe('fallback');
    expect(asNumber(7)).toBe(7);
    expect(asNumber(Number.NaN, 3)).toBe(3);
    expect(asNumber('7')).toBe(0);
  });

  it('asBoolean отсекает чужие типы', () => {
    expect(asBoolean(true)).toBe(true);
    expect(asBoolean('true')).toBe(false);
    expect(asBoolean(undefined, true)).toBe(true);
  });

  it('readPath читает вложенные ключи и индексы', () => {
    const payload = { choices: [{ message: { content: 'привет' } }] };
    expect(readPath(payload, ['choices', 0, 'message', 'content'])).toBe('привет');
    expect(readPath(payload, ['choices', 1, 'message'])).toBeUndefined();
    expect(readPath(payload, ['missing', 'deep'])).toBeUndefined();
    expect(readPath(null, ['a'])).toBeUndefined();
  });

  it('errorMessage достаёт текст из unknown', () => {
    expect(errorMessage(new Error('сбой'), '—')).toBe('сбой');
    expect(errorMessage('строка', '—')).toBe('строка');
    expect(errorMessage({ message: 'объект' }, '—')).toBe('—');
    expect(errorMessage(null, '—')).toBe('—');
  });
});
