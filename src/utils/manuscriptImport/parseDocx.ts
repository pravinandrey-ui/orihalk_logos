/**
 * DOCX → главы.
 *
 * DOCX — это ZIP с XML внутри. Читаем только `word/document.xml`: абзацы
 * `<w:p>`, текст `<w:t>`, переносы `<w:br/>`/`<w:cr/>` и табы `<w:tab/>`.
 * Картинки, таблицы и сноски текстом книги не являются: таблица читается
 * построчно (её ячейки — обычные абзацы), а об остальном честно предупреждаем.
 *
 * Абзацы уходят в общую модель разметки (`markup.ts`) текстом с `#`-заголовками
 * того же уровня, что и стиль Word (`Heading1` → `#`): так DOCX получает те же
 * правила склейки и нарезки глав, что TXT, HTML, FB2 и EPUB, и второго формата
 * разметки не появляется.
 */
import { readZip, ZipReadError, type ZipArchive } from '../zipReader';
import { BookImportError } from '../bookImport/limits';
import type { ParsedManuscript, ParseWarning } from './types';
import { warning } from './types';
import { decodeEntities } from './htmlText';
import { splitChapters } from './splitChapters';
import { stripExtension } from './parsePlain';

interface DocxParseOptions {
  fileName: string;
  bytes: number;
}

/** Основной документ Word: только он и нужен для текста книги. */
const DOCUMENT_PATH = 'word/document.xml';

/** Стиль абзаца → уровень заголовка: `Heading1`, `heading 1`, `Заголовок 1`. */
const HEADING_STYLE_RE = /^(?:heading|заголовок)\s*([1-6])$/i;

/** Абзац целиком (в таблицах `<w:p>` тоже абзацы — их читаем построчно). */
const PARAGRAPH_RE = /<w:p\b[^>]*>([\s\S]*?)<\/w:p\s*>/gi;

/**
 * Куски абзаца в порядке документа:
 *  - `<w:t>` — текст (несколько run'ов склеиваются);
 *  - `<w:br/>`/`<w:cr/>` — перенос строки;
 *  - `<w:tab/>` — таб.
 */
const RUN_TOKEN_RE =
  /<w:t\b[^>]*>([\s\S]*?)<\/w:t\s*>|<w:(br|cr)\b[^>]*\/?>|<w:tab\b[^>]*\/?>/gi;

/** Значение атрибута в строке тега (`w:val`, `r:id`, …). */
function attr(tag: string, name: string): string {
  const match = tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
  return match ? decodeEntities(match[1]).trim() : '';
}

/**
 * Уровень заголовка абзаца (1..6) или 0 для обычного текста.
 *
 * Стиль Word — главный признак (`Heading1`..`Heading6`). `outlineLvl` читаем
 * запасным: конвертеры и пользовательские стили часто не дают имени `Heading`,
 * но уровень структуры у них есть (0 — первый уровень).
 */
function headingLevel(paragraph: string): number {
  const styleTag = paragraph.match(/<w:pStyle\b[^>]*>/i);
  if (styleTag) {
    const style = HEADING_STYLE_RE.exec(attr(styleTag[0], 'w:val'));
    if (style) return Number(style[1]);
  }
  const outlineTag = paragraph.match(/<w:outlineLvl\b[^>]*>/i);
  if (outlineTag) {
    const outline = Number.parseInt(attr(outlineTag[0], 'w:val'), 10);
    if (outline >= 0 && outline <= 5) return outline + 1;
  }
  return 0;
}

/** Текст абзаца: все `<w:t>` подряд, переносы и табы на своих местах. */
function paragraphText(paragraph: string): string {
  // `<w:pPr>` содержит определения таб-стопов (`<w:tab w:pos=...>`), которые
  // не являются символами таба. Их нельзя токенизировать вместе с run'ами.
  const body = paragraph.replace(/<w:pPr\b[\s\S]*?<\/w:pPr>/gi, '');
  let text = '';
  for (const match of body.matchAll(RUN_TOKEN_RE)) {
    if (match[1] !== undefined) text += decodeEntities(match[1]);
    else if (match[2]) text += '\n';
    else text += '\t';
  }
  return text;
}

/** Что в документе есть, но в книгу не поедет: предупреждаем, а не молчим. */
function unsupportedWarnings(xml: string): ParseWarning[] {
  const warnings: ParseWarning[] = [];
  if (/<w:(?:drawing|pict|object)\b/i.test(xml)) {
    warnings.push(
      warning('unsupported-content', 'Изображения из DOCX не импортируются: в книгу едет только текст.')
    );
  }
  if (/<w:tbl\b/i.test(xml)) {
    warnings.push(
      warning(
        'unsupported-content',
        'Таблицы прочитаны построчно как текст: ячейки идут отдельными абзацами без вёрстки.'
      )
    );
  }
  if (/<w:(?:footnoteReference|endnoteReference|commentReference)\b/i.test(xml)) {
    warnings.push(
      warning(
        'unsupported-content',
        'Сноски и комментарии не импортируются: их текст остаётся в DOCX.'
      )
    );
  }
  return warnings;
}

/** Ошибка архива DOCX: повреждённый файл или не документ Word. */
function docxError(error: ZipReadError): BookImportError {
  return new BookImportError('docx-broken', error.message);
}

/**
 * Читает DOCX-архив и возвращает главы. Бросает `BookImportError('docx-broken')`,
 * если архив битый или в нём нет `word/document.xml`.
 */
export async function parseDocx(
  buffer: ArrayBuffer,
  options: DocxParseOptions
): Promise<ParsedManuscript> {
  let archive: ZipArchive;
  try {
    archive = await readZip(buffer);
  } catch (error) {
    if (error instanceof ZipReadError) throw docxError(error);
    throw error;
  }

  if (!archive.has(DOCUMENT_PATH)) {
    throw new BookImportError('docx-broken', 'В архиве нет word/document.xml.');
  }

  let xml: string;
  try {
    xml = await archive.readText(DOCUMENT_PATH);
  } catch (error) {
    if (error instanceof ZipReadError) throw docxError(error);
    throw error;
  }

  const warnings = unsupportedWarnings(xml);
  const lines: string[] = [];
  for (const match of xml.matchAll(PARAGRAPH_RE)) {
    const text = paragraphText(match[1]).trim();
    if (!text) continue;
    const level = headingLevel(match[1]);
    lines.push(level > 0 ? `${'#'.repeat(level)} ${text}` : text);
  }

  const { chapters, warnings: parsedWarnings, markup } = splitChapters(lines.join('\n\n'), {
    format: 'docx',
    fallbackFirstTitle: stripExtension(options.fileName),
  });
  warnings.push(...parsedWarnings);
  if (chapters.length === 0) {
    warnings.push(warning('empty-document', 'В DOCX не нашлось текста книги.'));
  }

  return {
    format: 'docx',
    fileName: options.fileName,
    suggestedTitle: stripExtension(options.fileName),
    chapters,
    markup,
    warnings,
    bytes: options.bytes,
    chars: chapters.reduce((sum, chapter) => sum + chapter.text.length, 0),
  };
}
