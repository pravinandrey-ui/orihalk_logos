/**
 * Определение формата файла книги: по расширению, а если расширения нет —
 * по первым строкам содержимого. ZIP без расширения (DOCX) опознаётся
 * содержимым архива уже после открытия: для этого есть `detectZipFormat`.
 */
import type { SourceFormat } from '../../types/bookImport';
import { readZip } from '../zipReader';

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
  docx: 'docx',
  doc: 'doc',
  odt: 'odt',
  pdf: 'pdf',
};

/** `accept` для `<input type="file">` — один источник с `EXTENSIONS`. */
export const IMPORT_ACCEPT =
  '.md,.markdown,.txt,.text,.html,.htm,.xhtml,.fb2,.epub,.docx,.doc,.odt,.pdf';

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
  // ZIP (DOCX/EPUB) без расширения: это архив, а не текст. Что именно внутри,
  // решает `detectZipFormat` по оглавлению архива.
  if (sample.startsWith('pk')) return null;
  if (sample.includes('<fictionbook')) return 'fb2';
  if (sample.includes('<html') || sample.includes('<!doctype html')) return 'html';
  if (sample.startsWith('%PDF')) return 'pdf';
  if (sample.trim().length > 0) return 'txt';
  return null;
}

/**
 * Формат ZIP-архива по его содержимому: DOCX опознаётся по
 * `[Content_Types].xml` с типом `wordprocessingml`. Нужен, когда у файла нет
 * расширения (переименованный или скачанный без имени документ).
 */
export async function detectZipFormat(buffer: ArrayBuffer): Promise<SourceFormat | null> {
  const archive = await readZip(buffer).catch(() => null);
  if (!archive) return null;
  if (archive.has('content.xml') && !archive.has('[Content_Types].xml')) return 'odt';
  if (!archive.has('[Content_Types].xml')) return null;
  const contentTypes = await archive.readText('[Content_Types].xml').catch(() => '');
  return contentTypes.includes('wordprocessingml') ? 'docx' : null;
}
