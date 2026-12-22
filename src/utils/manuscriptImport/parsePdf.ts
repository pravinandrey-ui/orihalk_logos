/**
 * PDF → текст. Поддерживается только PDF с текстовым слоем: сканы без OCR
 * честно отклоняются. Вёрстка и колонтитулы не переносятся — строки собираются
 * в абзацы по знакам конца предложения, а структуру глав автор проверяет в
 * предпросмотре. pdf.js загружается лениво и только при импорте PDF.
 */
import { BookImportError } from '../bookImport/limits';
import type { ParsedManuscript, ParseWarning } from './types';
import { warning } from './types';
import { splitChapters } from './splitChapters';
import { stripExtension } from './parsePlain';

interface PdfParseOptions {
  fileName: string;
  bytes: number;
}

interface PdfTextItem {
  str?: string;
  transform?: number[];
  hasEOL?: boolean;
}

const SENTENCE_END_RE = /[.!?…»"”)]\s*$/;
const HEADING_RE = /^(?:глава|часть|книга|том|раздел|пролог|эпилог|интерлюдия|chapter|part)\b/i;

/** Собирает строки страницы по вертикальной координате и порядку слева направо. */
function pageLines(items: PdfTextItem[]): string[] {
  const rows: Array<{ y: number; parts: Array<{ x: number; text: string }> }> = [];
  for (const item of items) {
    const text = (item.str ?? '').replace(/\u00a0/g, ' ').trim();
    if (!text) continue;
    const transform = item.transform ?? [1, 0, 0, 1, 0, 0];
    const x = transform[4] ?? 0;
    const y = transform[5] ?? 0;
    let row = rows.find(candidate => Math.abs(candidate.y - y) <= 2);
    if (!row) {
      row = { y, parts: [] };
      rows.push(row);
    }
    row.parts.push({ x, text });
  }
  rows.sort((left, right) => right.y - left.y);
  return rows
    .map(row =>
      row.parts
        .sort((left, right) => left.x - right.x)
        .map(part => part.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean);
}

/** Склеивает строки PDF в абзацы: перенос строки внутри предложения — пробел. */
function linesToParagraphs(lines: string[]): string[] {
  const paragraphs: string[] = [];
  let buffer = '';
  const flush = () => {
    const text = buffer.replace(/\s+/g, ' ').trim();
    if (text) paragraphs.push(text);
    buffer = '';
  };
  for (const line of lines) {
    if (HEADING_RE.test(line)) {
      flush();
      paragraphs.push(line);
      continue;
    }
    buffer = buffer ? `${buffer} ${line}` : line;
    if (SENTENCE_END_RE.test(line)) flush();
  }
  flush();
  return paragraphs;
}

export async function parsePdf(
  buffer: ArrayBuffer,
  options: PdfParseOptions
): Promise<ParsedManuscript> {
  let pdfjs: typeof import('pdfjs-dist/legacy/build/pdf.mjs');
  let workerUrl = '';
  try {
    pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    // В браузере worker нужен для разбора на отдельном потоке; в Node-тестах
    // pdf.js сам поднимает встроенный fake worker и внешний URL не требуется.
    if (typeof window !== 'undefined') {
      const workerModule = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      workerUrl = workerModule.default;
    }
  } catch {
    throw new BookImportError('pdf-broken', 'Не удалось загрузить модуль чтения PDF.');
  }
  if (workerUrl) pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  let destroyTask: (() => Promise<void>) | null = null;
  try {
    const task = pdfjs.getDocument({
      data: new Uint8Array(buffer),
      useWorkerFetch: false,
    });
    destroyTask = () => task.destroy();
    const pdfDoc = await task.promise;
    const meta = await pdfDoc.getMetadata().catch(() => null);
    const info = (meta?.info ?? {}) as { Title?: string; Author?: string };
    const allLines: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdfDoc.numPages; pageNumber += 1) {
      const page = await pdfDoc.getPage(pageNumber);
      const content = await page.getTextContent();
      allLines.push(...pageLines(content.items as PdfTextItem[]));
    }

    const rawText = allLines.join('\n').trim();
    if (!rawText) throw new BookImportError('pdf-no-text');

    const paragraphs = linesToParagraphs(allLines);
    const metaTitle = (info.Title ?? '').trim();
    const fallbackTitle = metaTitle || stripExtension(options.fileName);
    const warnings: ParseWarning[] = [
      warning(
        'unsupported-content',
        'PDF прочитан как текст: вёрстка, колонтитулы и переносы не переносятся. Проверьте главы в предпросмотре.'
      ),
    ];
    const { chapters, warnings: parsedWarnings, markup } = splitChapters(
      paragraphs.join('\n\n'),
      { format: 'pdf', fallbackFirstTitle: fallbackTitle }
    );
    warnings.push(...parsedWarnings);
    if (chapters.length === 0) {
      warnings.push(warning('empty-document', 'В PDF не нашлось текста книги.'));
    }
    return {
      format: 'pdf',
      fileName: options.fileName,
      suggestedTitle: fallbackTitle,
      ...(info.Author?.trim() ? { suggestedAuthor: info.Author.trim() } : {}),
      chapters,
      markup,
      warnings,
      bytes: options.bytes,
      chars: chapters.reduce((sum, chapter) => sum + chapter.text.length, 0),
    };
  } catch (error) {
    if (error instanceof BookImportError) throw error;
    const name = (error as { name?: string }).name ?? '';
    if (name === 'PasswordException') {
      throw new BookImportError('pdf-broken', 'PDF защищён паролем.');
    }
    throw new BookImportError('pdf-broken');
  } finally {
    await destroyTask?.().catch(() => undefined);
  }
}
