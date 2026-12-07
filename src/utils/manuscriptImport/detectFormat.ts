/**
 * Определение формата файла книги: по расширению, а если расширения нет —
 * по первым строкам содержимого.
 */
import type { SourceFormat } from '../../types/bookImport';

const EXTENSIONS: Record<string, SourceFormat> = {
  md: 'markdown',
  markdown: 'markdown',
  txt: 'txt',
  text: 'txt',
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  fb2: 'fb2',
  epub: 'epub',
};

/** `accept` для `<input type="file">` — один источник с `SOURCE_EXTENSIONS`. */
export const IMPORT_ACCEPT = '.md,.markdown,.txt,.text,.html,.htm,.xhtml,.fb2,.epub';

/** Расширение файла в нижнем регистре (без точки) или пустая строка. */
function fileExtension(fileName: string): string {
  const match = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  return match ? match[1] : '';
}

/**
 * Формат по имени файла и (опционально) началу текста. `null` — формат не
 * распознан: мастер покажет инлайн-ошибку, а не попытается «угадать» парсер.
 */
export function detectFormat(fileName: string, head = ''): SourceFormat | null {
  const byExtension = EXTENSIONS[fileExtension(fileName)];
  if (byExtension) return byExtension;

  const sample = head.slice(0, 2048).toLowerCase();
  if (sample.includes('<fictionbook')) return 'fb2';
  if (sample.includes('<html') || sample.includes('<!doctype html')) return 'html';
  if (sample.trim().length > 0) return 'txt';
  return null;
}
