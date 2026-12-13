import { describe, it, expect } from 'vitest';
import { buildZip, crc32 } from '../zip';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Разбор локальных заголовков ZIP — минимальный «читатель» для тестов. */
function readEntries(bytes: Uint8Array) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries: Array<{ name: string; method: number; size: number; data: Uint8Array }> = [];
  let offset = 0;
  while (offset + 4 <= bytes.length && dv.getUint32(offset, true) === 0x04034b50) {
    const method = dv.getUint16(offset + 8, true);
    const size = dv.getUint32(offset + 18, true);
    const nameLen = dv.getUint16(offset + 26, true);
    const extraLen = dv.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    entries.push({
      name: decoder.decode(bytes.subarray(nameStart, nameStart + nameLen)),
      method,
      size,
      data: bytes.subarray(dataStart, dataStart + size),
    });
    offset = dataStart + size;
  }
  return { entries, endOffset: offset };
}

describe('crc32', () => {
  it('совпадает с эталонными векторами', () => {
    expect(crc32(encoder.encode(''))).toBe(0);
    expect(crc32(encoder.encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(encoder.encode('The quick brown fox jumps over the lazy dog'))).toBe(0x414fa339);
  });

  it('меняется при изменении байта', () => {
    const a = crc32(encoder.encode('hello'));
    const b = crc32(encoder.encode('hellp'));
    expect(a).not.toBe(b);
  });
});

describe('buildZip', () => {
  const entries = [
    { name: 'mimetype', data: encoder.encode('application/epub+zip') },
    { name: 'META-INF/container.xml', data: encoder.encode('<container/>') },
  ];

  it('начинается с сигнатуры локального заголовка', () => {
    const bytes = buildZip(entries);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
  });

  it('сохраняет порядок записей, имена и данные', () => {
    const { entries: parsed } = readEntries(buildZip(entries));
    expect(parsed.map(e => e.name)).toEqual(['mimetype', 'META-INF/container.xml']);
    expect(decoder.decode(parsed[0].data)).toBe('application/epub+zip');
    expect(decoder.decode(parsed[1].data)).toBe('<container/>');
  });

  it('пишет mimetype первым и без сжатия (STORED)', () => {
    const { entries: parsed } = readEntries(buildZip(entries));
    expect(parsed[0].name).toBe('mimetype');
    expect(parsed[0].method).toBe(0);
    expect(parsed.every(e => e.method === 0)).toBe(true);
  });

  it('завершается записью End of Central Directory', () => {
    const bytes = buildZip(entries);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(dv.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
    // Число записей в EOCD совпадает с числом локальных заголовков.
    expect(dv.getUint16(bytes.length - 22 + 10, true)).toBe(entries.length);
  });

  it('корректно собирает пустой архив', () => {
    const bytes = buildZip([]);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(bytes.length).toBe(22);
    expect(dv.getUint32(0, true)).toBe(0x06054b50);
    expect(dv.getUint16(10, true)).toBe(0);
  });
});
