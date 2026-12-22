/**
 * Точка входа парсера рукописи: байты файла → главы с предупреждениями.
 *
 * Здесь же — общие лимиты (размер файла и текста, число глав) и защита от
 * «файла не того формата»: парсер не бросает исключения формата, он бросает
 * `BookImportError` с кодом, который мастер показывает инлайном.
 */
import type { ManuscriptMarkup, ParsedManuscript, ParseWarning } from './types';
import { warning } from './types';
import type { SourceFormat } from '../../types/bookImport';
import { BookImportError, assertFileSize, assertTextSize } from '../bookImport/limits';
import { decodeBytes, isSuspectEncoding } from '../textDecoding';
import { detectFormat, detectZipFormat } from './detectFormat';
import { parsePlain } from './parsePlain';
import { parseHtml } from './parseHtml';
import { parseFb2 } from './parseFb2';
import { parseEpub } from './parseEpub';
import { parseDocx } from './parseDocx';
import { parseDoc } from './parseDoc';
import { parseOdt } from './parseOdt';
import { chapterTexts, chaptersFromMarks } from './markupModel';

export type { ParsedChapter, ParsedManuscript, ParseWarning, ParseHints } from './types';
export type { ChapterMark, ManuscriptMarkup, MarkupParagraph } from './types';
export { detectFormat, detectZipFormat, IMPORT_ACCEPT } from './detectFormat';
export { decodeBytes } from '../textDecoding';

/**
 * Главы без текста не едут в анализ, но и марки держать нельзя: главы — проекция
 * марок 1:1, иначе номера разъедутся. Потолок числа глав уже применён
 * пост-обработкой марок (`postProcessMarks`), здесь — только вырожденные пустые.
 */
function dropEmptyChapters(markup: ManuscriptMarkup): ManuscriptMarkup {
  const texts = chapterTexts(markup.paragraphs, markup.marks);
  const marks = markup.marks.filter((_mark, index) => (texts[index] ?? '').trim().length > 0);
  return marks.length === markup.marks.length ? markup : { paragraphs: markup.paragraphs, marks };
}

/**
 * Предупреждение «кодировка, похоже, угадана неверно»: шаг «Файл» покажет выбор
 * кодировки и кнопку «Перечитать». Текст не портится — читается как прочитался,
 * но автор видит причину кракозябр, а не молчаливый результат.
 */
function encodingWarning(warnings: ParseWarning[], text: string): ParseWarning[] {
  if (warnings.some(item => item.code === 'encoding-suspect')) return warnings;
  if (!isSuspectEncoding(text)) return warnings;
  return [
    ...warnings,
    warning(
      'encoding-suspect',
      'Похоже, кодировка файла определена неверно: в тексте видны нечитаемые символы. '
        + 'Выберите кодировку вручную и перечитайте файл.'
    ),
  ];
}

/**
 * Разбирает буфер файла. `fileName` нужен для определения формата и названия,
 * `encoding` — осознанный выбор пользователя (иначе определение автоматическое).
 * Бросает `BookImportError` (код + русский текст) — его ловит мастер.
 */
async function parseManuscriptBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  encoding?: string
): Promise<ParsedManuscript> {
  const bytes = buffer.byteLength;
  assertFileSize(bytes);

  // Расширения нет, а файл — ZIP: формат решает содержимое архива (DOCX).
  const format = detectFormat(fileName, sampleOf(buffer)) ?? (await detectZipFormat(buffer));
  if (!format) throw new BookImportError('unsupported-format');

  const parsed = await parseByFormat(buffer, fileName, format, encoding);
  const markup = dropEmptyChapters(parsed.markup);
  // Главы парсера уже несут подсказку названия (например `<title>` для первой),
  // поэтому пересобираем их только если марки действительно изменились.
  const chapters =
    markup === parsed.markup
      ? parsed.chapters
      : chaptersFromMarks(markup.paragraphs, markup.marks, parsed.chapters[0]?.title);
  if (chapters.length === 0) throw new BookImportError('empty-document');

  return {
    ...parsed,
    chapters,
    markup,
    bytes: parsed.bytes || bytes,
    chars: chapters.reduce((sum, chapter) => sum + chapter.text.length, 0),
  };
}

/** Начало файла как ASCII-строка: по ней определяется формат без полного чтения. */
function sampleOf(buffer: ArrayBuffer): string {
  const head = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 2048));
  let sample = '';
  for (let index = 0; index < head.length; index += 1) {
    sample += String.fromCharCode(head[index]);
  }
  return sample;
}

async function parseByFormat(
  buffer: ArrayBuffer,
  fileName: string,
  format: SourceFormat,
  encoding?: string
): Promise<ParsedManuscript> {
  const bytes = buffer.byteLength;
  if (
    format === 'epub' ||
    format === 'docx' ||
    format === 'doc' ||
    format === 'odt' ||
    format === 'pdf'
  ) {
    // Архивы и бинарные контейнеры разжимаются/читаются внутри, поэтому лимит
    // знаков проверяем после разбора: файл в 8 МБ легко даёт десятки мегабайт.
    let parsed: ParsedManuscript;
    if (format === 'epub') parsed = await parseEpub(buffer, { fileName, bytes });
    else if (format === 'docx') parsed = await parseDocx(buffer, { fileName, bytes });
    else if (format === 'doc') parsed = await parseDoc(buffer, { fileName, bytes });
    else if (format === 'odt') parsed = await parseOdt(buffer, { fileName, bytes });
    else {
      const { parsePdf } = await import('./parsePdf');
      parsed = await parsePdf(buffer, { fileName, bytes });
    }
    assertTextSize(parsed.chapters.reduce((sum, chapter) => sum + chapter.text.length, 0));
    return parsed;
  }

  let text: string;
  try {
    text = decodeBytes(buffer, encoding);
  } catch {
    throw new BookImportError('unsupported-format');
  }
  assertTextSize(text.length);

  const withEncoding = (manuscript: ParsedManuscript): ParsedManuscript => ({
    ...manuscript,
    warnings: encodingWarning(manuscript.warnings, text),
  });

  switch (format) {
    case 'markdown':
    case 'txt':
      return withEncoding(parsePlain(text, { fileName, format, bytes }));
    case 'html':
      return withEncoding(parseHtml(text, { fileName, bytes }));
    case 'fb2':
      return withEncoding(parseFb2(text, { fileName, bytes }));
    default:
      throw new BookImportError('unsupported-format');
  }
}

/** Разбирает выбранный пользователем файл (`<input type="file">` / дроп). */
export async function parseManuscriptFile(
  file: File,
  encoding?: string
): Promise<ParsedManuscript> {
  assertFileSize(file.size);
  const buffer = await file.arrayBuffer();
  return parseManuscriptBuffer(buffer, file.name, encoding);
}
