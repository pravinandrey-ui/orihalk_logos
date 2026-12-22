import { describe, it, expect } from 'vitest';
import { parseDoc } from '../manuscriptImport/parseDoc';
import { detectFormat, IMPORT_ACCEPT } from '../manuscriptImport/detectFormat';

/**
 * Синтетический OLE2/CFB с потоками WordDocument и 0Table. Файл собирается
 * вручную, чтобы тест читал настоящий контейнер и таблицу фрагментов Word 97,
 * а не проверял заглушку.
 */
function buildCfbDocument(text: string): ArrayBuffer {
  const sectorSize = 512;
  const wordSize = 4096;
  const tableSize = 4096;
  const word = new Uint8Array(wordSize);
  const wordView = new DataView(word.buffer);
  wordView.setUint16(0, 0xa5ec, true);
  wordView.setUint16(0x0a, 0, true); // 0Table
  const textOffset = 0x300;
  const encoded = new Uint8Array(text.length * 2);
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    encoded[index * 2] = code & 0xff;
    encoded[index * 2 + 1] = code >> 8;
  }
  word.set(encoded, textOffset);

  const table = new Uint8Array(tableSize);
  const tableView = new DataView(table.buffer);
  // Pcdt: kind=2, lcb=16, CP[0]=0, CP[1]=text.length, один PCD.
  table[0] = 2;
  tableView.setUint32(1, 16, true);
  tableView.setUint32(5, 0, true);
  tableView.setUint32(9, text.length, true);
  tableView.setUint32(15, textOffset, true); // PCD + 2
  wordView.setUint32(0x01a2, 0, true);
  wordView.setUint32(0x01a6, 16, true);

  const totalSectors = 18;
  const buffer = new ArrayBuffer(512 + totalSectors * sectorSize);
  const view = new DataView(buffer);
  view.setUint16(0x18, 0x003e, true); // minor version
  view.setUint16(0x1a, 0x0003, true); // major version
  view.setUint16(0x1c, 0xfffe, true); // byte order
  view.setUint16(0x1e, 9, true); // sector shift: 512 bytes
  view.setUint16(0x20, 6, true); // mini sector shift: 64 bytes
  view.setUint32(0x2c, 1, true); // numFAT
  view.setUint32(0x30, 0, true); // firstDir
  view.setUint32(0x38, 4096, true);
  view.setUint32(0x3c, 0xfffffffe, true);
  view.setUint32(0x40, 0, true);
  view.setUint32(0x44, 0xfffffffe, true);
  view.setUint32(0x48, 0, true);
  view.setUint32(0x4c, 1, true); // DIFAT[0] = FAT sector 1
  for (let index = 1; index < 109; index += 1) view.setUint32(0x4c + index * 4, 0xffffffff, true);
  // Сигнатура CFB.
  const signature = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  const headerBytes = new Uint8Array(buffer, 0, 8);
  headerBytes.set(signature);

  const sectorOffset = (id: number) => 512 + id * sectorSize;
  // FAT в секторе 1.
  const fat = new Uint32Array(sectorSize / 4).fill(0xffffffff);
  fat[1] = 0xfffffffd;
  fat[0] = 0xfffffffe; // directory one sector
  const chain = (start: number, count: number) => {
    for (let i = 0; i < count - 1; i += 1) fat[start + i] = start + i + 1;
    fat[start + count - 1] = 0xfffffffe;
  };
  chain(2, 8);
  chain(10, 8);
  new Uint32Array(buffer, sectorOffset(1), sectorSize).set(fat);

  // Directory в секторе 0.
  const writeEntry = (slot: number, name: string, type: number, start: number, size: number) => {
    const offset = sectorOffset(0) + slot * 128;
    const dv = new DataView(buffer, offset, 128);
    for (let i = 0; i < name.length; i += 1) dv.setUint16(i * 2, name.charCodeAt(i), true);
    dv.setUint16(0x40, (name.length + 1) * 2, true);
    dv.setUint8(0x42, type);
    dv.setUint32(0x74, start, true);
    dv.setUint32(0x78, size, true);
  };
  writeEntry(0, 'Root Entry', 5, 0xfffffffe, 0);
  writeEntry(1, 'WordDocument', 2, 2, wordSize);
  writeEntry(2, '0Table', 2, 10, tableSize);

  new Uint8Array(buffer, sectorOffset(2), wordSize).set(word);
  new Uint8Array(buffer, sectorOffset(10), tableSize).set(table);
  return buffer;
}

describe('parseDoc', () => {
  it('читает текст из OLE2-контейнера Word 97 по таблице фрагментов', async () => {
    const text = 'Глава 1\rПривет мир\rГлава 2\rВторой текст';
    const buffer = buildCfbDocument(text);
    const manuscript = await parseDoc(buffer, { fileName: 'старая.doc', bytes: buffer.byteLength });

    expect(manuscript.format).toBe('doc');
    const joined = manuscript.chapters.map(chapter => chapter.text).join('\n');
    expect(joined).toContain('Привет мир');
    expect(manuscript.chapters.length).toBe(2);
    expect(manuscript.chapters[1].text).toContain('Второй текст');
  });

  it('понимает расширение и accept', () => {
    expect(detectFormat('старая.doc')).toBe('doc');
    expect(IMPORT_ACCEPT).toContain('.doc');
  });

  it('отклоняет не-OLE файл с понятной ошибкой', async () => {
    const broken = new TextEncoder().encode('not a doc').buffer as ArrayBuffer;
    await expect(
      parseDoc(broken, { fileName: 'старая.doc', bytes: broken.byteLength })
    ).rejects.toMatchObject({ code: 'doc-broken' });
  });
});
