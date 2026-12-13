import { describe, it, expect } from 'vitest';
import { decodeBytes, detectEncoding, normalizeEncodingLabel } from '../textDecoding';

/**
 * Файлы книг приходят из библиотек в cp1251 и с BOM. Ошибка здесь — «кракозябры»
 * на весь роман, поэтому кодировка проверяется по каждому признаку отдельно.
 */

/** Байты в windows-1251 для «Привет мир»: буквы, которых нет в ASCII. */
const CP1251 = new Map([
  ['П', 0xcf],
  ['р', 0xf0],
  ['и', 0xe8],
  ['в', 0xe2],
  ['е', 0xe5],
  ['т', 0xf2],
  ['м', 0xec],
]);

function cp1251(text: string): Uint8Array {
  return new Uint8Array([...text].map(char => CP1251.get(char) ?? char.charCodeAt(0)));
}

describe('normalizeEncodingLabel', () => {
  it('приводит бытовые подписи к именам TextDecoder', () => {
    expect(normalizeEncodingLabel('UTF8')).toBe('utf-8');
    expect(normalizeEncodingLabel('cp1251')).toBe('windows-1251');
    expect(normalizeEncodingLabel('x-cp1251')).toBe('windows-1251');
    expect(normalizeEncodingLabel('  ')).toBe('');
  });
});

describe('detectEncoding', () => {
  it('видит BOM UTF-8', () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x41]);
    expect(detectEncoding(bytes)).toBe('utf-8');
  });

  it('читает XML-декларацию FB2', () => {
    const head = '<?xml version="1.0" encoding="windows-1251"?><FictionBook>';
    const bytes = new Uint8Array([...head].map(char => char.charCodeAt(0)));
    expect(detectEncoding(bytes)).toBe('windows-1251');
  });

  it('читает meta charset HTML', () => {
    const head = '<html><head><meta charset="windows-1251"></head>';
    const bytes = new Uint8Array([...head].map(char => char.charCodeAt(0)));
    expect(detectEncoding(bytes)).toBe('windows-1251');
  });

  it('без декларации определяет cp1251 по невалидному UTF-8', () => {
    const bytes = cp1251('Привет мир');
    expect(detectEncoding(bytes)).toBe('windows-1251');
    expect(decodeBytes(bytes.buffer as ArrayBuffer)).toContain('Привет');
  });
});

describe('decodeBytes', () => {
  it('снимает BOM у UTF-8', () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x41, 0x42]);
    expect(decodeBytes(bytes.buffer as ArrayBuffer)).toBe('AB');
  });

  it('не бросает на пустом файле', () => {
    expect(decodeBytes(new ArrayBuffer(0))).toBe('');
  });

  it('возвращает текст с символами замены, а не исключение', () => {
    const bytes = new Uint8Array([0x41, 0xff, 0xfe, 0x42]);
    expect(() => decodeBytes(bytes.buffer as ArrayBuffer)).not.toThrow();
  });
});
