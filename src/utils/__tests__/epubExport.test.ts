import { describe, it, expect } from 'vitest';
import { buildEpub } from '../epubExport';
import { buildManuscriptExport } from '../manuscriptExport';
import type { Book } from '../../types/book';

const decoder = new TextDecoder();

/** Минимальный «читатель» локальных заголовков ZIP. */
function readEntries(bytes: Uint8Array) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries: Array<{ name: string; method: number; text: string }> = [];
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
      text: decoder.decode(bytes.subarray(dataStart, dataStart + size)),
    });
    offset = dataStart + size;
  }
  return entries;
}

function makeBook(chapterCount = 2): Book {
  return {
    id: 'book-1',
    title: 'Чёрный маяк',
    genre: 'Мистический детектив',
    synopsis: 'Смотритель исчезает в шторм.',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: Array.from({ length: chapterCount }, (_, i) => ({
      id: `ch-${i + 1}`,
      number: i + 1,
      title: `Глава ${i + 1}`,
      plan: '',
      content: 'Первый абзац.\n\nВторой абзац.',
      entitiesChanged: [],
      contentHistory: [],
      wordCount: 4,
    })),
    createdAt: Date.UTC(2026, 0, 2),
    updatedAt: 1,
  };
}

describe('buildEpub', () => {
  it('кладёт mimetype первой записью и без сжатия', () => {
    const entries = readEntries(buildEpub(makeBook()));
    expect(entries[0].name).toBe('mimetype');
    expect(entries[0].text).toBe('application/epub+zip');
    expect(entries[0].method).toBe(0);
  });

  it('включает container.xml, content.opf и toc.ncx', () => {
    const entries = readEntries(buildEpub(makeBook()));
    const names = entries.map(e => e.name);
    expect(names).toContain('META-INF/container.xml');
    expect(names).toContain('OEBPS/content.opf');
    expect(names).toContain('OEBPS/toc.ncx');
    expect(names).toContain('OEBPS/style.css');

    const container = entries.find(e => e.name === 'META-INF/container.xml')!;
    expect(container.text).toContain('OEBPS/content.opf');

    const opf = entries.find(e => e.name === 'OEBPS/content.opf')!;
    expect(opf.text).toContain('<dc:title>Чёрный маяк</dc:title>');
    // Аннотация и жанр не должны теряться при выгрузке.
    expect(opf.text).toContain('<dc:description>Смотритель исчезает в шторм.</dc:description>');
    expect(opf.text).toContain('<dc:subject>Мистический детектив</dc:subject>');
    expect(opf.text).toContain('chapter-1.xhtml');
    expect(opf.text).toContain('<itemref idref="chapter-2" />');

    const ncx = entries.find(e => e.name === 'OEBPS/toc.ncx')!;
    expect(ncx.text).toContain('<navPoint id="navPoint-1"');
    expect(ncx.text).toContain('chapter-1.xhtml');
  });

  it('includeBible добавляет Библию мира в FB2 и EPUB', () => {
    const book = {
      ...makeBook(),
      entities: {
        characters: [
          {
            id: 'c1',
            name: 'Смотритель',
            description: 'Хранитель маяка',
            status: 'active' as const,
            canonFacts: ['Не покидает остров'],
          },
        ],
        locations: [],
        items: [],
        plotLines: [],
      },
    };

    const fb2 = buildManuscriptExport(book, 'fb2', { includeBible: true });
    expect(fb2.content).toContain('<body name="bible">');
    expect(fb2.content).toContain('Смотритель');
    expect(fb2.content).toContain('Не покидает остров');

    const epub = buildManuscriptExport(book, 'epub', { includeBible: true });
    const entries = readEntries(epub.bytes!);
    expect(entries.map(entry => entry.name)).toContain('OEBPS/bible.xhtml');
    expect(
      entries.find(entry => entry.name === 'OEBPS/content.opf')!.text
    ).toContain('bible.xhtml');
    expect(entries.find(entry => entry.name === 'OEBPS/toc.ncx')!.text).toContain(
      'Библия мира'
    );

    // Без флага Библия не попадает в выгрузку.
    expect(buildManuscriptExport(book, 'fb2').content).not.toContain('<body name="bible">');
  });

  it('делает XHTML-файл на главу с абзацами', () => {
    const entries = readEntries(buildEpub(makeBook(3)));
    const chapters = entries.filter(e => /^OEBPS\/chapter-\d+\.xhtml$/.test(e.name));
    expect(chapters.map(c => c.name)).toEqual([
      'OEBPS/chapter-1.xhtml',
      'OEBPS/chapter-2.xhtml',
      'OEBPS/chapter-3.xhtml',
    ]);
    expect(chapters[0].text).toContain('xmlns="http://www.w3.org/1999/xhtml"');
    expect(chapters[0].text).toContain('<p>Первый абзац.</p>');
    expect(chapters[0].text).toContain('<p>Второй абзац.</p>');
  });
});

describe('buildManuscriptExport: fb2 и epub', () => {
  it('fb2 — текстовый артефакт с расширением .fb2', () => {
    const artifact = buildManuscriptExport(makeBook(), 'fb2');
    expect(artifact.filename).toBe('Чёрный_маяк.fb2');
    expect(artifact.content).toContain('<FictionBook');
    expect(artifact.bytes).toBeUndefined();
  });

  it('epub — бинарный артефакт с расширением .epub', () => {
    const artifact = buildManuscriptExport(makeBook(), 'epub');
    expect(artifact.filename).toBe('Чёрный_маяк.epub');
    expect(artifact.content).toBeUndefined();
    expect(artifact.bytes).toBeInstanceOf(Uint8Array);
    expect(artifact.mime).toBe('application/epub+zip');
  });

  it('нумерует имя файла при пакетной выгрузке', () => {
    const artifact = buildManuscriptExport(makeBook(), 'txt', { index: 2 });
    expect(artifact.filename).toBe('Чёрный_маяк_2.txt');
  });
});

/**
 * Варианты веток в рукописи: по умолчанию — основная линия («одна история, один
 * финал»), вариантные главы приезжают только по осознанному запросу.
 */
describe('buildManuscriptExport: вариантные главы', () => {
  function branching(): Book {
    const book = makeBook(3);
    book.branches = [{ id: 'br1', title: 'Ирис уходит', forkChapterId: 'ch-2' }];
    book.chapters = [
      ...book.chapters,
      {
        ...book.chapters[2],
        id: 'ch-variant',
        number: 4,
        title: 'ВАРИАНТ_ВЕТКИ',
        branchId: 'br1',
        predecessorIds: ['ch-2'],
      },
    ];
    return book;
  }

  it('по умолчанию выгружается только основная линия', () => {
    const artifact = buildManuscriptExport(branching(), 'txt');
    expect(artifact.content).toContain('Глава 3');
    expect(artifact.content).not.toContain('ВАРИАНТ_ВЕТКИ');
  });

  it('с includeVariants вариантные главы остаются на месте', () => {
    const artifact = buildManuscriptExport(branching(), 'txt', { includeVariants: true });
    expect(artifact.content).toContain('ВАРИАНТ_ВЕТКИ');
  });

  it('EPUB без флага не содержит файла варианта', () => {
    const entries = readEntries(buildManuscriptExport(branching(), 'epub').bytes!);
    const chapters = entries.filter(entry => /^OEBPS\/chapter-\d+\.xhtml$/.test(entry.name));
    expect(chapters).toHaveLength(3);
    expect(chapters.some(entry => entry.text.includes('ВАРИАНТ_ВЕТКИ'))).toBe(false);
  });
});

describe('buildEpub: разметка, сноски, эпиграф и словарь', () => {
  function bookWith(content: string, extraFields: Record<string, unknown> = {}): Book {
    const book = makeBook(1);
    book.chapters = [{ ...book.chapters[0], content, ...extraFields }];
    return book;
  }

  function chapterText(bytes: Uint8Array): string {
    const entries = readEntries(bytes);
    return entries.find(entry => entry.name === 'OEBPS/chapter-1.xhtml')!.text;
  }

  it('превращает марки в теги XHTML без сырых звёздочек', () => {
    const text = chapterText(buildEpub(bookWith('**жирный** и *курсив*')));
    expect(text).toContain('<strong>жирный</strong>');
    expect(text).toContain('<em>курсив</em>');
    expect(text).not.toContain('**');
  });

  it('цитата и список — настоящие блоки, разрыв сцены — hr', () => {
    const text = chapterText(buildEpub(bookWith('> цитата\n\n• пункт\n\n* * *')));
    expect(text).toContain('<blockquote>');
    expect(text).toContain('<ul>');
    expect(text).toContain('<li>пункт</li>');
    expect(text).toContain('hr class="scene-break"');
    expect(text).not.toContain('• ');
  });

  it('сноска — noteref с кликабельной ссылкой и aside в конце главы', () => {
    const text = chapterText(
      buildEpub(bookWith('Тут АК[^1].\n\n[^1]: Академический комитет'))
    );
    expect(text).toContain('epub:type="noteref"');
    expect(text).toContain('href="#fn-1"');
    expect(text).toContain('epub:type="footnote"');
    expect(text).toContain('Академический комитет');
    expect(text).not.toContain('[^1]');
  });

  it('эпиграф — blockquote.epigraph с подписью', () => {
    const text = chapterText(
      buildEpub(bookWith('Текст', { epigraph: { text: 'Маяк светит.', source: 'Старая карта' } }))
    );
    expect(text).toContain('blockquote class="epigraph"');
    expect(text).toContain('— Старая карта');
  });

  it('словарь — отдельный файл, spine и пункт оглавления', () => {
    const withoutTerms = readEntries(buildEpub(makeBook()));
    expect(withoutTerms.map(entry => entry.name)).not.toContain('OEBPS/glossary.xhtml');

    const book = makeBook();
    book.terms = [{ id: 't1', term: 'АК', definition: 'Академический комитет', kind: 'abbr' }];
    const entries = readEntries(buildEpub(book));
    const glossary = entries.find(entry => entry.name === 'OEBPS/glossary.xhtml');
    expect(glossary).toBeTruthy();
    expect(glossary!.text).toContain('<dt>АК</dt>');
    expect(glossary!.text).toContain('Академический комитет');

    const opf = entries.find(entry => entry.name === 'OEBPS/content.opf')!;
    expect(opf.text).toContain('idref="glossary"');
    const ncx = entries.find(entry => entry.name === 'OEBPS/toc.ncx')!;
    expect(ncx.text).toContain('glossary.xhtml');
  });
});
