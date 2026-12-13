/**
 * DOCX без внешних зависимостей: минимальный OOXML-пакет в своём ZIP-писателе.
 *
 * Поддерживается то, что автор реально правит: заголовки, абзацы, жирный,
 * курсив, подчёркивание, цитаты, списки, разрыв сцены, системные блоки, сноски
 * и эпиграф. Иллюстрации не встраиваются (DOCX-картинки — отдельный слой
 * отношений); вместо них честная текстовая пометка.
 *
 * Модуль чистый: без React и сторов. Собирает готовые байты для выгрузки.
 */
import type { Book, Chapter } from '../types/book';
import { parseMarkupBlocks, type InlineRun, type MarkupBlock } from './markupBlocks';
import { exportStoryGroups } from './storyExport';
import { bibleSections } from './bibleSections';
import { escapeXml } from './fb2Export';
import { buildZip, type ZipEntry } from './zip';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

interface DocxContext {
  footnotes: string[];
  /** Локальный номер сноски главы → глобальный id. */
  footnoteIds: Map<number, number>;
}

function runXml(run: InlineRun, ctx: DocxContext): string {
  if (run.kind === 'footnote') {
    const id = ctx.footnoteIds.get(run.number);
    return id === undefined ? '' : `<w:r><w:footnoteReference w:id="${id}"/></w:r>`;
  }
  const props: string[] = [];
  if (run.styles.includes('bold')) props.push('<w:b/>');
  if (run.styles.includes('italic')) props.push('<w:i/>');
  if (run.styles.includes('underline')) props.push('<w:u w:val="single"/>');
  const rPr = props.length > 0 ? `<w:rPr>${props.join('')}</w:rPr>` : '';
  return `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(run.text)}</w:t></w:r>`;
}

function paragraphXml(
  runs: InlineRun[],
  ctx: DocxContext,
  options: { style?: string; align?: string } = {}
): string {
  const pPrParts: string[] = [];
  if (options.style) pPrParts.push(`<w:pStyle w:val="${options.style}"/>`);
  if (options.align) pPrParts.push(`<w:jc w:val="${options.align}"/>`);
  const pPr = pPrParts.length > 0 ? `<w:pPr>${pPrParts.join('')}</w:pPr>` : '';
  return `<w:p>${pPr}${runs.map(run => runXml(run, ctx)).join('')}</w:p>`;
}

function blockXml(block: MarkupBlock, ctx: DocxContext): string {
  switch (block.kind) {
    case 'paragraph':
      return block.lines.map(line => paragraphXml(line, ctx)).join('');
    case 'quote':
      return block.lines
        .map(line => paragraphXml(line, ctx, { style: 'Quote' }))
        .join('');
    case 'list':
      return block.items
        .map(item => paragraphXml([{ kind: 'text', text: '• ', styles: [] }, ...item], ctx, {
          style: 'ListParagraph',
        }))
        .join('');
    case 'scene':
      return paragraphXml([{ kind: 'text', text: '* * *', styles: [] }], ctx, {
        align: 'center',
      });
    case 'system':
      return paragraphXml(block.runs, ctx, { style: 'System' });
    case 'image':
      return paragraphXml(
        [
          {
            kind: 'text',
            text: `[Иллюстрация: ${block.marker.caption?.trim() || block.marker.assetId}]`,
            styles: [],
          },
        ],
        ctx,
        { align: 'center' }
      );
    default:
      return '';
  }
}

function chapterXml(chapter: Chapter, ctx: DocxContext): string {
  const parts: string[] = [
    paragraphXml([{ kind: 'text', text: chapter.title || `Глава ${chapter.number}`, styles: [] }], ctx, {
      style: 'Heading1',
    }),
  ];
  if (chapter.epigraph?.text) {
    for (const line of chapter.epigraph.text.split('\n')) {
      parts.push(paragraphXml([{ kind: 'text', text: line, styles: ['italic'] }], ctx, { style: 'Quote' }));
    }
    if (chapter.epigraph.source) {
      parts.push(
        paragraphXml([{ kind: 'text', text: `— ${chapter.epigraph.source}`, styles: [] }], ctx, {
          style: 'Quote',
          align: 'right',
        })
      );
    }
  }

  const parsed = parseMarkupBlocks(chapter.content || '', { renumber: true });
  // Локальные номера сносок этой главы получают глобальные id; текст кладём в
  // общий footnotes.xml.
  for (const footnote of parsed.footnotes) {
    const id = ctx.footnotes.length + 1;
    ctx.footnoteIds.set(footnote.number, id);
    ctx.footnotes.push(footnote.text);
  }
  for (const block of parsed.blocks) parts.push(blockXml(block, ctx));
  ctx.footnoteIds.clear();
  return parts.join('');
}

function documentXml(
  book: Book,
  options: { includeBible?: boolean } = {}
): { document: string; footnotes: string[] } {
  const ctx: DocxContext = { footnotes: [], footnoteIds: new Map() };
  const body: string[] = [
    paragraphXml([{ kind: 'text', text: book.title, styles: [] }], ctx, { style: 'Title' }),
  ];
  if (book.synopsis?.trim()) {
    body.push(paragraphXml([{ kind: 'text', text: book.synopsis.trim(), styles: ['italic'] }], ctx));
  }
  let firstChapter = true;
  for (const group of exportStoryGroups(book)) {
    if (group.title) {
      body.push(
        paragraphXml([{ kind: 'text', text: group.title, styles: [] }], ctx, { style: 'Title' })
      );
    }
    for (const chapter of group.chapters) {
      if (!firstChapter) body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      body.push(chapterXml(chapter, ctx));
      firstChapter = false;
    }
  }
  if (options.includeBible) {
    const sections = bibleSections(book);
    if (sections.length > 0) {
      body.push(
        paragraphXml([{ kind: 'text', text: 'Библия мира', styles: [] }], ctx, {
          style: 'Heading1',
        })
      );
      for (const section of sections) {
        body.push(
          paragraphXml([{ kind: 'text', text: section.title, styles: [] }], ctx, {
            style: 'Heading2',
          })
        );
        for (const entry of section.entries) {
          body.push(
            paragraphXml(
              [
                {
                  kind: 'text',
                  text: `${entry.name}${entry.text ? ` — ${entry.text}` : ''}`,
                  styles: [],
                },
              ],
              ctx,
              { style: 'ListParagraph' }
            )
          );
        }
      }
    }
  }
  return {
    document: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="850" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    footnotes: ctx.footnotes,
  };
}

function footnotesXml(footnotes: string[]): string {
  const items = footnotes
    .map(
      (text, index) =>
        `<w:footnote w:id="${index + 1}">${paragraphXml(
          [{ kind: 'text', text, styles: [] }],
          { footnotes: [], footnoteIds: new Map() }
        )}</w:footnote>`
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:footnotes xmlns:w="${W_NS}"><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${items}</w:footnotes>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>
</Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>
</Relationships>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W_NS}">
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="24"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="48"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="34"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="System"><w:name w:val="System"/><w:basedOn w:val="Normal"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/></w:rPr></w:style>
</w:styles>`;

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

/** Собирает DOCX-пакет. */
export function buildDocx(book: Book, options: { includeBible?: boolean } = {}): Uint8Array {
  const { document, footnotes } = documentXml(book, options);
  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: utf8(CONTENT_TYPES) },
    { name: '_rels/.rels', data: utf8(ROOT_RELS) },
    { name: 'word/document.xml', data: utf8(document) },
    { name: 'word/_rels/document.xml.rels', data: utf8(DOC_RELS) },
    { name: 'word/styles.xml', data: utf8(STYLES) },
    { name: 'word/footnotes.xml', data: utf8(footnotesXml(footnotes)) },
  ];
  return buildZip(entries);
}
