/**
 * ODT → главы. OpenDocument Text — ZIP с `content.xml` и `meta.xml`; читаем
 * только текст абзацев и заголовков, вёрстку не переносим. Формат сводится к
 * той же разметке `#`-заголовков, что DOCX, поэтому нарезка глав одна.
 */
import { readZip, ZipReadError, type ZipArchive } from '../zipReader';
import { BookImportError } from '../bookImport/limits';
import type { ParsedManuscript, ParseWarning } from './types';
import { warning } from './types';
import { decodeEntities } from './htmlText';
import { splitChapters } from './splitChapters';
import { stripExtension } from './parsePlain';

interface OdtParseOptions {
  fileName: string;
  bytes: number;
}

const CONTENT_PATH = 'content.xml';
const META_PATH = 'meta.xml';
const PARAGRAPH_OR_HEADING_RE = /<text:(h|p)\b([^>]*)>([\s\S]*?)<\/text:\1\s*>/gi;

function attr(tag: string, name: string): string {
  const match = tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
  return match ? decodeEntities(match[1]) : '';
}

/** Текст внутри абзаца ODT: пробелы, табы и переносы без служебных тегов. */
function paragraphText(inner: string): string {
  const withoutNotes = inner.replace(/<text:note\b[\s\S]*?<\/text:note\s*>/gi, ' ');
  const withWhitespace = withoutNotes
    .replace(/<text:s\b[^>]*\/>/gi, match => {
      const count = Number.parseInt(attr(match, 'text:c') || '1', 10);
      return ' '.repeat(Number.isFinite(count) && count > 0 ? Math.min(count, 40) : 1);
    })
    .replace(/<text:tab\b[^>]*\/>/gi, '\t')
    .replace(/<text:line-break\b[^>]*\/>/gi, '\n');
  return decodeEntities(withWhitespace.replace(/<[^>]*>/g, '')).replace(/\u00a0/g, ' ');
}

function metaValue(xml: string, tag: string): string | undefined {
  const match = xml.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>`, 'i'));
  if (!match) return undefined;
  const value = decodeEntities(match[1].replace(/<[^>]*>/g, '')).trim();
  return value || undefined;
}

function unsupportedWarnings(xml: string): ParseWarning[] {
  const warnings: ParseWarning[] = [];
  if (/<(?:draw:frame|draw:image|draw:g)\b/i.test(xml)) {
    warnings.push(
      warning('unsupported-content', 'Изображения из ODT не импортируются: в книгу едет только текст.')
    );
  }
  if (/<table:table\b/i.test(xml)) {
    warnings.push(
      warning(
        'unsupported-content',
        'Таблицы прочитаны построчно как текст: ячейки идут отдельными абзацами без вёрстки.'
      )
    );
  }
  if (/<text:note\b/i.test(xml)) {
    warnings.push(
      warning('unsupported-content', 'Сноски из ODT не импортируются: их текст остался в файле.')
    );
  }
  return warnings;
}

function odtError(error: ZipReadError): BookImportError {
  return new BookImportError('odt-broken', error.message);
}

export async function parseOdt(
  buffer: ArrayBuffer,
  options: OdtParseOptions
): Promise<ParsedManuscript> {
  let archive: ZipArchive;
  try {
    archive = await readZip(buffer);
  } catch (error) {
    if (error instanceof ZipReadError) throw odtError(error);
    throw error;
  }
  if (!archive.has(CONTENT_PATH)) {
    throw new BookImportError('odt-broken', 'В архиве нет content.xml.');
  }

  let xml: string;
  try {
    xml = await archive.readText(CONTENT_PATH);
  } catch (error) {
    if (error instanceof ZipReadError) throw odtError(error);
    throw error;
  }
  const metaXml = archive.has(META_PATH)
    ? await archive.readText(META_PATH).catch(() => '')
    : '';
  const metaTitle = metaValue(metaXml, 'dc:title') ?? metaValue(xml, 'dc:title');
  const metaAuthor = metaValue(metaXml, 'meta:initial-creator');

  const warnings = unsupportedWarnings(xml);
  const lines: string[] = [];
  for (const match of xml.matchAll(PARAGRAPH_OR_HEADING_RE)) {
    const kind = match[1].toLowerCase();
    const tag = `<text:${kind} ${match[2]}>`;
    const raw = paragraphText(match[3]).trim();
    if (!raw) continue;
    if (kind === 'h') {
      const levelRaw = Number.parseInt(attr(tag, 'text:outline-level') || '1', 10);
      const level = Number.isFinite(levelRaw) ? Math.min(6, Math.max(1, levelRaw)) : 1;
      lines.push(`${'#'.repeat(level)} ${raw.replace(/\s+/g, ' ')}`);
    } else {
      lines.push(raw);
    }
  }

  const fallbackTitle = metaTitle || stripExtension(options.fileName);
  const { chapters, warnings: parsedWarnings, markup } = splitChapters(lines.join('\n\n'), {
    format: 'odt',
    fallbackFirstTitle: fallbackTitle,
  });
  warnings.push(...parsedWarnings);
  if (chapters.length === 0) {
    warnings.push(warning('empty-document', 'В ODT не нашлось текста книги.'));
  }

  return {
    format: 'odt',
    fileName: options.fileName,
    suggestedTitle: fallbackTitle,
    ...(metaAuthor ? { suggestedAuthor: metaAuthor } : {}),
    chapters,
    markup,
    warnings,
    bytes: options.bytes,
    chars: chapters.reduce((sum, chapter) => sum + chapter.text.length, 0),
  };
}
