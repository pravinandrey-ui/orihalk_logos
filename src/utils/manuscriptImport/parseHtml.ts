/**
 * HTML → главы.
 *
 * Документ разбирается как текст: скрипты и стили вырезаются, заголовки
 * `h1..h3` становятся границами глав, остальное читается как обычный текст и
 * попадает в общую модель разметки (`markup.ts`). Ни `innerHTML`, ни
 * `DOMParser`: в разметку книги мы не верим, а текст никогда не исполняется.
 *
 * Секции из `<hN>` подаются как «текст с заголовками» (`sectionsToHeadingText`):
 * так HTML идёт тем же путём, что TXT, и получает склейку крошечных секций и
 * нарезку длинных, которых раньше у него не было.
 */
import type { ParsedManuscript, ParseWarning } from './types';
import { splitHtmlSections, readHtmlTitle, sectionsToHeadingText, htmlToText } from './htmlText';
import { splitChapters } from './splitChapters';
import { stripExtension } from './parsePlain';
import { warning } from './types';

interface HtmlParseOptions {
  fileName: string;
  bytes: number;
  suggestedTitle?: string;
  suggestedGenre?: string;
}

/** Разбор HTML-файла книги. */
export function parseHtml(html: string, options: HtmlParseOptions): ParsedManuscript {
  const warnings: ParseWarning[] = [];
  const documentTitle = readHtmlTitle(html);
  const bookTitle = options.suggestedTitle || documentTitle || stripExtension(options.fileName);

  const sections = splitHtmlSections(html);
  const source = sectionsToHeadingText(sections) || htmlToText(html);
  const { chapters, warnings: parsedWarnings, markup } = splitChapters(source, {
    format: 'html',
    // Секция без названия (текст до первого заголовка) получает название книги:
    // иначе первая глава осталась бы «Глава 1» при живом `<title>`.
    fallbackFirstTitle: bookTitle,
  });
  warnings.push(...parsedWarnings);

  if (chapters.length === 0) {
    warnings.push(warning('empty-document', 'В HTML-файле не нашлось текста книги.'));
  }

  return {
    format: 'html',
    fileName: options.fileName,
    suggestedTitle: bookTitle,
    suggestedGenre: options.suggestedGenre,
    chapters,
    markup,
    warnings,
    bytes: options.bytes,
    chars: chapters.reduce((sum, chapter) => sum + chapter.text.length, 0),
  };
}
