import { describe, it, expect } from 'vitest';
import { parseDocx } from '../manuscriptImport/parseDocx';
import { detectFormat, detectZipFormat, IMPORT_ACCEPT } from '../manuscriptImport/detectFormat';
import { BookImportError } from '../bookImport/limits';
import { buildZip } from '../zip';

/**
 * DOCX — ZIP с XML внутри. Фикстура собирается тем же ZIP-писателем, что и
 * EPUB, поэтому тест проверяет настоящий путь чтения архива, а не заглушку.
 */

const encoder = new TextEncoder();

const CONTENT_TYPES = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
  '<Default Extension="xml" ContentType="application/xml"/>',
  '<Override PartName="/word/document.xml" ',
  'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
  '</Types>',
].join('');

function zipBuffer(files: Array<{ name: string; text: string }>): ArrayBuffer {
  const bytes = buildZip(
    files.map(file => ({ name: file.name, data: encoder.encode(file.text) }))
  );
  return bytes.buffer as ArrayBuffer;
}

function docxBuffer(documentXml: string): ArrayBuffer {
  return zipBuffer([
    { name: '[Content_Types].xml', text: CONTENT_TYPES },
    { name: 'word/document.xml', text: documentXml },
  ]);
}

function documentXml(body: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    `<w:body>${body}</w:body>`,
    '</w:document>',
  ].join('');
}

function paragraph(inner: string, style?: string): string {
  const properties = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : '';
  return `<w:p>${properties}${inner}</w:p>`;
}

function run(text: string): string {
  return `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`;
}

describe('parseDocx', () => {
  it('читает заголовки и абзацы, склеивает runs, сохраняет переносы и табы', async () => {
    const xml = documentXml(
      [
        paragraph(run('Глава первая'), 'Heading1'),
        paragraph(run('Первый ') + run('абзац.')),
        paragraph(
          '<w:r><w:t>Строка один</w:t><w:br/><w:t>Строка два</w:t><w:tab/><w:t>После таба</w:t></w:r>'
        ),
        '<w:p></w:p>',
        paragraph(run('Вторая часть'), 'Заголовок 2'),
        paragraph(run('Текст второй части.')),
      ].join('')
    );

    const manuscript = await parseDocx(docxBuffer(xml), {
      fileName: 'Рукопись.docx',
      bytes: xml.length,
    });

    expect(manuscript.format).toBe('docx');
    expect(manuscript.suggestedTitle).toBe('Рукопись');
    expect(manuscript.chapters.map(chapter => chapter.title)).toEqual([
      'Глава первая',
      'Вторая часть',
    ]);
    expect(manuscript.chapters[0].text).toContain('Первый абзац.');
    expect(manuscript.chapters[0].text).toContain('Строка один');
    expect(manuscript.chapters[0].text).toContain('Строка два После таба');
    // Пустой `<w:p></w:p>` не стал абзацем.
    expect(manuscript.markup.paragraphs.every(item => item.text.trim())).toBe(true);
    expect(manuscript.markup.paragraphs.filter(item => item.heading)).toHaveLength(2);
  });

  it('понимает стили heading 3 и Heading6 без учёта регистра', async () => {
    const xml = documentXml(
      [
        paragraph(run('Третий уровень'), 'heading 3'),
        paragraph(run('Текст после третьего.')),
        paragraph(run('Шестой уровень'), 'Heading6'),
        paragraph(run('Текст после шестого.')),
      ].join('')
    );

    const manuscript = await parseDocx(docxBuffer(xml), { fileName: 'стили.docx', bytes: xml.length });

    expect(manuscript.chapters.map(chapter => chapter.title)).toEqual([
      'Третий уровень',
      'Шестой уровень',
    ]);
  });

  it('без word/document.xml бросает понятную BookImportError', async () => {
    const buffer = zipBuffer([{ name: '[Content_Types].xml', text: CONTENT_TYPES }]);

    await expect(parseDocx(buffer, { fileName: 'битый.docx', bytes: 100 })).rejects.toMatchObject({
      name: 'BookImportError',
      code: 'docx-broken',
      message: expect.stringContaining('word/document.xml'),
    });
  });

  it('на не-ZIP файле бросает BookImportError, а не ошибку архива', async () => {
    const buffer = encoder.encode('это текст, а не документ Word').buffer as ArrayBuffer;

    const error = await parseDocx(buffer, { fileName: 'текст.docx', bytes: 30 }).catch(
      (caught: unknown) => caught
    );

    expect(error).toBeInstanceOf(BookImportError);
    expect((error as BookImportError).code).toBe('docx-broken');
  });

  it('предупреждает о картинках, таблицах и сносках, не теряя текст', async () => {
    const xml = documentXml(
      [
        paragraph(run('Глава'), 'Heading1'),
        `<w:tbl><w:tr><w:tc>${paragraph(run('Ячейка таблицы'))}</w:tc></w:tr></w:tbl>`,
        paragraph('<w:r><w:drawing/><w:t>С картинкой</w:t></w:r>'),
        paragraph(
          '<w:r><w:t>Сноска</w:t><w:footnoteReference w:id="1"/><w:commentReference w:id="0"/></w:r>'
        ),
      ].join('')
    );

    const manuscript = await parseDocx(docxBuffer(xml), { fileName: 'всё.docx', bytes: xml.length });
    const codes = manuscript.warnings.map(item => item.code);
    const text = manuscript.chapters.map(chapter => chapter.text).join('\n');

    expect(codes.filter(code => code === 'unsupported-content')).toHaveLength(3);
    expect(text).toContain('Ячейка таблицы');
    expect(text).toContain('С картинкой');
    expect(text).toContain('Сноска');
  });
});

describe('определение DOCX', () => {
  it('по расширению и в accept-списке', () => {
    expect(detectFormat('Рукопись.DOCX')).toBe('docx');
    expect(IMPORT_ACCEPT).toContain('.docx');
  });

  it('ZIP без расширения опознаётся по [Content_Types].xml с wordprocessingml', async () => {
    const buffer = docxBuffer(documentXml(paragraph(run('Текст'))));

    expect(await detectZipFormat(buffer)).toBe('docx');
  });

  it('обычный ZIP (EPUB) не выдаётся за DOCX', async () => {
    const buffer = zipBuffer([{ name: 'mimetype', text: 'application/epub+zip' }]);

    expect(await detectZipFormat(buffer)).toBeNull();
  });

  it('ZIP без расширения не считается обычным текстом', () => {
    expect(detectFormat('book', 'PK\u0003\u0004')).toBeNull();
  });
});
