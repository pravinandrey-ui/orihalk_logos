import { describe, it, expect } from 'vitest';
import { readZip, ZipReadError } from '../zipReader';

/**
 * EPUB — это ZIP, и архив приходит из файла пользователя, то есть недоверенный.
 * Проверяем ровно то, что защищает приложение: чтение без распаковки, отбрасывание
 * небезопасных имён и честную ошибку на битом файле.
 *
 * Архив собирается вручную (метод STORED): `deflate-raw` в node недоступен без
 * `DecompressionStream`, а проверять нужно разбор каталога, а не inflate.
 */

interface StoredFile {
  name: string;
  text: string;
}

/** Минимальный ZIP: локальные заголовки → центральный каталог → EOCD. */
function storedZip(files: StoredFile[]): ArrayBuffer {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.text);

    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0, true);
    localView.setUint16(8, 0, true); // STORED
    localView.setUint32(14, crc32(data), true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    localView.setUint16(28, 0, true);
    local.set(name, 30);

    chunks.push(local, data);

    const entry = new Uint8Array(46 + name.length);
    const entryView = new DataView(entry.buffer);
    entryView.setUint32(0, 0x02014b50, true);
    entryView.setUint16(4, 20, true);
    entryView.setUint16(6, 20, true);
    entryView.setUint16(8, 0, true);
    entryView.setUint16(10, 0, true); // STORED
    entryView.setUint32(16, crc32(data), true);
    entryView.setUint32(20, data.length, true);
    entryView.setUint32(24, data.length, true);
    entryView.setUint16(28, name.length, true);
    entryView.setUint32(42, offset, true);
    entry.set(name, 46);
    central.push(entry);

    offset += local.length + data.length;
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, files.length, true);
  eocdView.setUint16(10, files.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);

  const parts = [...chunks, ...central, eocd];
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(total);
  let cursor = 0;
  for (const part of parts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  return output.buffer;
}

/** CRC32 нужен только для «настоящего» заголовка: читатель его не проверяет. */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

describe('readZip', () => {
  it('читает записи STORED и отдаёт текст', async () => {
    const buffer = storedZip([
      { name: 'mimetype', text: 'application/epub+zip' },
      { name: 'META-INF/container.xml', text: '<container/>' },
    ]);
    const archive = await readZip(buffer);

    expect(archive.names).toEqual(['mimetype', 'META-INF/container.xml']);
    expect(archive.has('mimetype')).toBe(true);
    expect(await archive.readText('mimetype')).toBe('application/epub+zip');
    expect(archive.namesBySuffix('.xml')).toEqual(['META-INF/container.xml']);
  });

  it('отбрасывает имена с выходом за пределы архива', async () => {
    const buffer = storedZip([
      { name: '../secret.txt', text: 'нет' },
      { name: '/etc/passwd', text: 'нет' },
      { name: 'OEBPS/chapter1.xhtml', text: '<p>Глава</p>' },
    ]);
    const archive = await readZip(buffer);

    expect(archive.names).toEqual(['OEBPS/chapter1.xhtml']);
    expect(archive.has('../secret.txt')).toBe(false);
  });

  it('не находит файл и говорит об этом по-русски', async () => {
    const archive = await readZip(storedZip([{ name: 'a.txt', text: 'a' }]));
    await expect(archive.readText('b.txt')).rejects.toThrow(ZipReadError);
  });

  it('бросает ZipReadError на файле, который не ZIP', async () => {
    const buffer = new TextEncoder().encode('это просто текст книги').buffer;
    await expect(readZip(buffer as ArrayBuffer)).rejects.toThrow(ZipReadError);
  });
});
