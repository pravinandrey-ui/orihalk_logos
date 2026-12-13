import { describe, it, expect } from 'vitest';
import {
  extractJsonObject,
  parseJsonFromLLM,
  repairJsonObject,
  revisionTextFrom,
} from '../jsonExtract';

describe('extractJsonObject', () => {
  it('extracts a plain object', () => {
    expect(extractJsonObject('{"a":1}')).toBe('{"a":1}');
  });

  it('strips markdown code fences', () => {
    const raw = 'Вот результат:\n```json\n{"a":1}\n```';
    expect(extractJsonObject(raw)).toBe('{"a":1}');
  });

  it('strips a fence even when surrounded by prose', () => {
    const raw = 'Ответ модели:\n```json\n{"a":1}\n```\nКонец ответа.';
    expect(extractJsonObject(raw)).toBe('{"a":1}');
  });

  it('ignores text before and after the JSON', () => {
    const raw = 'Конечно! Вот JSON: {"a":1,"b":2} — надеюсь, подойдёт.';
    expect(JSON.parse(extractJsonObject(raw))).toEqual({ a: 1, b: 2 });
  });

  it('handles nested braces and braces inside strings', () => {
    const raw = 'prefix {"outer":{"text":"a } b { c"},"n":3} suffix';
    expect(parseJsonFromLLM<{ n: number; outer: { text: string } }>(raw)).toEqual({
      outer: { text: 'a } b { c' },
      n: 3,
    });
  });

  it('handles escaped quotes inside strings', () => {
    const raw = '{"text":"он сказал \\"привет\\""}';
    expect(parseJsonFromLLM<{ text: string }>(raw)).toEqual({ text: 'он сказал "привет"' });
  });

  it('extracts arrays', () => {
    const raw = 'Идеи: [1, 2, {"x":3}] done';
    expect(parseJsonFromLLM<unknown[]>(raw)).toEqual([1, 2, { x: 3 }]);
  });

  it('returns the raw tail when the object is not closed', () => {
    expect(extractJsonObject('{"a":1')).toBe('{"a":1');
  });

  it('returns empty string for empty input', () => {
    expect(extractJsonObject('')).toBe('');
  });

  it('returns the untouched text when there is no JSON at all', () => {
    expect(extractJsonObject('мусорный ответ без json')).toBe('мусорный ответ без json');
  });
});

describe('repairJsonObject', () => {
  it('is idempotent on valid JSON', () => {
    const valid = '{"a":1,"b":[2,3],"c":{"d":"e"}}';
    expect(repairJsonObject(valid)).toBe(valid);
    expect(repairJsonObject(repairJsonObject(valid))).toBe(valid);
  });

  it('is idempotent on already-repaired truncation', () => {
    const repaired = repairJsonObject('{"a":"hello wor');
    expect(repairJsonObject(repaired)).toBe(repaired);
  });

  it('escapes raw newlines inside string values', () => {
    expect(repairJsonObject('{"a":"line1\nline2"}')).toBe('{"a":"line1\\nline2"}');
  });

  it('returns text without a JSON start unchanged', () => {
    expect(repairJsonObject('мусор')).toBe('мусор');
    expect(repairJsonObject('')).toBe('');
  });

  it('closes an unclosed top-level object', () => {
    expect(repairJsonObject('{"a":1')).toBe('{"a":1}');
  });
});

describe('parseJsonFromLLM repair fallback', () => {
  it('repairs a value truncated mid-string', () => {
    expect(parseJsonFromLLM<{ a: string }>('{"a":"hello wor')).toEqual({ a: 'hello wor' });
  });

  it('repairs a dangling trailing comma', () => {
    expect(parseJsonFromLLM<{ a: number }>('{"a":1,')).toEqual({ a: 1 });
  });

  it('repairs unclosed nested brackets', () => {
    expect(parseJsonFromLLM<{ a: Array<{ b: number }> }>('{"a":[{"b":1')).toEqual({ a: [{ b: 1 }] });
  });

  it('repairs a raw newline inside a string value', () => {
    expect(parseJsonFromLLM<{ a: string }>('{"a":"line1\nline2"}')).toEqual({ a: 'line1\nline2' });
  });

  it('repairs a dangling key without a value', () => {
    expect(parseJsonFromLLM<{ a: number }>('{"a":1,"b":')).toEqual({ a: 1 });
  });

  it('repairs a truncated top-level array', () => {
    expect(parseJsonFromLLM<number[]>('[1, 2,')).toEqual([1, 2]);
  });

  it('repairs JSON that came wrapped in a markdown fence', () => {
    expect(parseJsonFromLLM<{ a: number }>('Результат:\n```json\n{"a": 1,\n```')).toEqual({ a: 1 });
  });

  it('throws when the answer contains no JSON at all', () => {
    expect(() => parseJsonFromLLM('полностью мусорный ответ')).toThrow();
  });
});

describe('revisionTextFrom', () => {
  it('берёт текст из поля `prose` — первым в приоритете', () => {
    expect(revisionTextFrom({ prose: 'Правка.', text: 'другое' })).toBe('Правка.');
  });

  it('понимает остальные поля приоритета по одному', () => {
    expect(revisionTextFrom({ revision: 'Ревизия.' })).toBe('Ревизия.');
    expect(revisionTextFrom({ text: 'Текст.' })).toBe('Текст.');
    expect(revisionTextFrom({ content: 'Содержание.' })).toBe('Содержание.');
    expect(revisionTextFrom({ revised: 'Переписанное.' })).toBe('Переписанное.');
  });

  it('пропускает пустые строки и берёт следующее поле', () => {
    expect(revisionTextFrom({ prose: '   ', text: 'Текст.' })).toBe('Текст.');
  });

  it('возвращает null, если текста в ответе нет', () => {
    expect(revisionTextFrom({ score: 7, notes: ['больше диалога'] })).toBeNull();
  });

  it('возвращает null на не-объекте', () => {
    expect(revisionTextFrom(null)).toBeNull();
    expect(revisionTextFrom('строка')).toBeNull();
    expect(revisionTextFrom(42)).toBeNull();
    expect(revisionTextFrom(['prose'])).toBeNull();
  });
});
