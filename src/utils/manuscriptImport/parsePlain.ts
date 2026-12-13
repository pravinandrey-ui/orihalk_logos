/**
 * TXT и Markdown: текст читается почти как есть.
 *
 * Разметку намеренно не «причёсываем»: `*…*`, `**…**`, `__…__`, `> ` — это
 * авторская вёрстка, которую приложение умеет показывать в редакторе. Снимаем
 * только то, что мешало бы чтению: `#` у заголовков (они стали названиями глав),
 * и делаем это в `buildParagraphs` — то есть в самой разметке, а не в главах:
 * иначе ручная правка марок вернула бы хэши обратно в текст.
 */
import type { ParsedManuscript } from './types';
import { splitChapters } from './splitChapters';

interface PlainParseOptions {
  fileName: string;
  format: 'txt' | 'markdown';
  bytes: number;
  suggestedTitle?: string;
  suggestedAuthor?: string;
  suggestedGenre?: string;
}

/** Имя файла без расширения — запасное название книги. */
export function stripExtension(fileName: string): string {
  return fileName.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim();
}

/** Разбор TXT/MD. */
export function parsePlain(text: string, options: PlainParseOptions): ParsedManuscript {
  const source = (text || '').replace(/\r\n?/g, '\n');
  // Единый путь: `#` и «Глава N» распознаёт реестр заголовков, а главы — производное
  // от марок. Разбор по исходному тексту, а не по «причёсанному».
  const { chapters, warnings, markup } = splitChapters(source, { format: options.format });

  return {
    format: options.format,
    fileName: options.fileName,
    suggestedTitle: options.suggestedTitle || stripExtension(options.fileName),
    suggestedAuthor: options.suggestedAuthor,
    suggestedGenre: options.suggestedGenre,
    chapters,
    markup,
    warnings,
    bytes: options.bytes,
    chars: source.length,
  };
}
