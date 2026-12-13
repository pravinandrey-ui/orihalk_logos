import { describe, it, expect } from 'vitest';
import type { Book, Chapter } from '../../types/book';
import { exportBookAsHtml, exportBookAsMarkdown, exportBookAsTxt } from '../exportHelpers';
import { buildFb2 } from '../fb2Export';
import { buildEpub } from '../epubExport';
import { exportStoryGroups, storyExportTitle } from '../storyExport';

const decoder = new TextDecoder();

function chapter(number: number, storyId: string, overrides: Partial<Chapter> = {}): Chapter {
  return {
    id: `ch-${number}`,
    number,
    title: `Глава ${number}`,
    plan: '',
    content: `Текст главы ${number}.`,
    entitiesChanged: [],
    contentHistory: [],
    wordCount: 3,
    storyId,
    ...overrides,
  };
}

function collection(): Book {
  return {
    id: 'collection-1',
    title: 'Ночные рассказы',
    genre: 'Проза',
    synopsis: 'Пять историй под одной обложкой.',
    kind: 'collection',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    stories: [
      { id: 's1', title: 'Тихий омут' },
      { id: 's2', title: '' },
    ],
    collectionConfig: { chaptersPerStory: 2 },
    chapters: [chapter(1, 's1'), chapter(2, 's1'), chapter(3, 's2')],
    createdAt: Date.UTC(2026, 0, 2),
    updatedAt: 1,
  };
}

function flatBook(): Book {
  return { ...collection(), kind: 'book', stories: undefined, collectionConfig: undefined };
}

/** Минимальный «читатель» локальных заголовков ZIP (как в epubExport.test). */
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

describe('exportStoryGroups', () => {
  it('режет сборник по рассказам', () => {
    const groups = exportStoryGroups(collection());
    expect(groups.map(group => group.title)).toEqual([
      'Рассказ 1. Тихий омут',
      'Рассказ 2',
    ]);
    expect(groups.map(group => group.chapters.length)).toEqual([2, 1]);
  });

  it('оставляет книгу плоским списком', () => {
    expect(exportStoryGroups(flatBook())).toEqual([
      { title: '', chapters: flatBook().chapters },
    ]);
  });

  it('не дублирует слово «Рассказ» в заголовке', () => {
    expect(storyExportTitle('Рассказ 3', 0)).toBe('Рассказ 3');
    expect(storyExportTitle('', 2)).toBe('Рассказ 3');
    expect(storyExportTitle('Тихий омут', 1)).toBe('Рассказ 2. Тихий омут');
  });
});

describe('выгрузка сборника', () => {
  it('TXT отделяет рассказы заголовком', () => {
    const text = exportBookAsTxt(collection());
    expect(text).toContain('=== Рассказ 1. Тихий омут ===');
    expect(text).toContain('--- Глава 1 ---');
    expect(text).toContain('--- Глава 3 ---');
  });

  it('Markdown вкладывает главы в рассказ', () => {
    const markdown = exportBookAsMarkdown(collection());
    expect(markdown).toContain('## Рассказ 1. Тихий омут');
    expect(markdown).toContain('### Глава 1');
    expect(markdown).toContain('  - [Глава 1]');
  });

  it('Markdown: якоря читаемые и уникальные для одинаковых глав', () => {
    const book = {
      ...collection(),
      chapters: [
        chapter(1, 's1', { title: 'Глава 1' }),
        chapter(2, 's1', { title: 'Глава 1' }),
      ],
    };
    const markdown = exportBookAsMarkdown(book);
    expect(markdown).toContain('](#глава-1)');
    expect(markdown).toContain('](#глава-1-1)');
    expect(markdown).not.toContain('%D0');
  });

  it('HTML оборачивает главы в секцию рассказа', () => {
    const html = exportBookAsHtml(collection());
    expect(html).toContain('<section class="story">');
    expect(html).toContain('<h2 class="story-title">Рассказ 1. Тихий омут</h2>');
    expect(html).toContain('<h3>Глава 1</h3>');
  });

  it('HTML не дублирует id сносок разных глав', () => {
    const book = {
      ...collection(),
      chapters: [
        chapter(1, 's1', { content: 'Первая[^1].\n\n[^1]: первая сноска' }),
        chapter(2, 's1', { content: 'Вторая[^1].\n\n[^1]: вторая сноска' }),
      ],
    };
    const html = exportBookAsHtml(book);
    expect(html.match(/id="fn-1"/g)).toHaveLength(1);
    expect(html).toContain('id="fn-2"');
    expect(html.match(/id="fnref-1"/g)).toHaveLength(1);
    expect(html).toContain('id="fnref-2"');
  });

  it('FB2 вкладывает секции глав в секцию рассказа', () => {
    const xml = buildFb2(collection());
    expect(xml.match(/<section>/g)).toHaveLength(5);
    expect(xml).toContain('<title><p>Рассказ 1. Тихий омут</p></title>');
    expect(xml).toContain('<title><p>Глава 1</p></title>');
  });

  it('FB2 книги остаётся плоским', () => {
    const xml = buildFb2(flatBook());
    expect(xml.match(/<section>/g)).toHaveLength(3);
    expect(xml).not.toContain('Тихий омут');
  });

  it('EPUB строит двухуровневое оглавление', () => {
    const entries = readEntries(buildEpub(collection()));
    const ncx = entries.find(entry => entry.name === 'OEBPS/toc.ncx')!;

    expect(ncx.text).toContain('dtb:depth" content="2"');
    expect(ncx.text).toContain('<text>Рассказ 1. Тихий омут</text>');
    expect(ncx.text.match(/<navPoint /g)).toHaveLength(5);
  });

  it('EPUB книги остаётся одноуровневым', () => {
    const entries = readEntries(buildEpub(flatBook()));
    const ncx = entries.find(entry => entry.name === 'OEBPS/toc.ncx')!;
    expect(ncx.text).toContain('dtb:depth" content="1"');
    expect(ncx.text.match(/<navPoint /g)).toHaveLength(3);
  });
});
