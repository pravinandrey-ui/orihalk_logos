import { describe, expect, it } from 'vitest';
import { buildDocx } from '../docxExport';
import { buildManuscriptExport } from '../manuscriptExport';
import { readZip } from '../zipReader';
import type { Book } from '../../types/book';

const decoder = new TextDecoder();

/** Минимальный читатель локальных заголовков ZIP (как в EPUB-тестах). */
function readEntries(bytes: Uint8Array) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries: Array<{ name: string; text: string }> = [];
  let offset = 0;
  while (offset + 4 <= bytes.length && dv.getUint32(offset, true) === 0x04034b50) {
    const size = dv.getUint32(offset + 18, true);
    const nameLen = dv.getUint16(offset + 26, true);
    const extraLen = dv.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    entries.push({
      name: decoder.decode(bytes.subarray(nameStart, nameStart + nameLen)),
      text: decoder.decode(bytes.subarray(dataStart, dataStart + size)),
    });
    offset = dataStart + size;
  }
  return entries;
}

function makeBook(): Book {
  return {
    id: 'docx-book',
    title: 'Повтор',
    genre: 'Мистика',
    synopsis: 'Смотритель маяка.',
    updatedAt: 1,
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [
      {
        id: 'c1',
        number: 1,
        title: 'Глава 1',
        plan: '',
        content: 'Свет маяка дрожал.\n\n![[img:a1|Маяк]]\n\nСноска[^1].\n\n[^1]: Пояснение.',
      },
    ],
  } as unknown as Book;
}

describe('DOCX', () => {
  it('собирает минимальный OOXML-пакет', () => {
    const entries = readEntries(buildDocx(makeBook()));
    const names = entries.map(entry => entry.name);
    expect(names).toContain('[Content_Types].xml');
    expect(names).toContain('word/document.xml');
    expect(names).toContain('word/footnotes.xml');

    const document = entries.find(entry => entry.name === 'word/document.xml')!.text;
    expect(document).toContain('Повтор');
    expect(document).toContain('Свет маяка дрожал.');
    expect(document).toContain('<w:footnoteReference w:id="1"/>');
    expect(document).toContain('[Иллюстрация: Маяк]');

    const footnotes = entries.find(entry => entry.name === 'word/footnotes.xml')!.text;
    expect(footnotes).toContain('w:type="separator" w:id="-1"');
    expect(footnotes).toContain('w:type="continuationSeparator" w:id="0"');
    expect(footnotes).toContain('Пояснение.');
  });

  it('выгрузка рукописи отдаёт .docx и правильный mime', () => {
    const artifact = buildManuscriptExport(makeBook(), 'docx');
    expect(artifact.filename.endsWith('.docx')).toBe(true);
    expect(artifact.mime).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    expect(artifact.bytes?.length).toBeGreaterThan(0);
    expect(readEntries(artifact.bytes!).some(entry => entry.name === 'word/styles.xml')).toBe(
      true
    );
  });

  it('архив читается центральным каталогом ZIP', async () => {
    const bytes = buildDocx(makeBook());
    const copy = new Uint8Array(bytes);
    const archive = await readZip(copy.buffer);
    expect(archive.names).toContain('word/document.xml');
  });

  it('по флагу добавляет Библию мира', () => {
    const book = makeBook();
    book.entities.characters = [
      { id: 'c1', name: 'Сомов', description: 'смотритель', status: 'active' },
    ] as typeof book.entities.characters;
    const plain = readEntries(buildDocx(book))
      .find(entry => entry.name === 'word/document.xml')!.text;
    const withBible = readEntries(buildDocx(book, { includeBible: true }))
      .find(entry => entry.name === 'word/document.xml')!.text;
    expect(plain).not.toContain('Библия мира');
    expect(withBible).toContain('Библия мира');
    expect(withBible).toContain('Сомов');
  });
});
