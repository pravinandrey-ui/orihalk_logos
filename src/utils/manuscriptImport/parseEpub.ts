/**
 * EPUB → главы.
 *
 * Путь чтения: ZIP → `META-INF/container.xml` → корневой `.opf` → `manifest` и
 * `spine` (порядок чтения из spine, а не из архива) → XHTML-документы через
 * HTML-разбор. Заголовок главы берётся из оглавления (`nav`/`toc.ncx`), иначе —
 * из первого `h1..h3` документа.
 *
 * Как и FB2, документы уходят в общую модель разметки (`markup.ts`) как текст с
 * `#`-заголовками: титул и примечания больше не становятся отдельными главами —
 * крошечные секции склеиваются, длинные режутся.
 *
 * Обложка и картинки не читаются: текст книги — единственное, что нам нужно.
 */
import { readZip, ZipReadError, type ZipArchive } from '../zipReader';
import { BookImportError } from '../bookImport/limits';
import { encodingFromProlog } from '../textDecoding';
import type { ParsedChapter, ParsedManuscript, ParseWarning } from './types';
import { warning } from './types';
import { collapse, decodeEntities, htmlToText, sectionsToHeadingText, splitHtmlSections } from './htmlText';
import { splitChapters } from './splitChapters';
import { stripExtension } from './parsePlain';

interface EpubParseOptions {
  fileName: string;
  bytes: number;
}

/**
 * Чтение XHTML/NCX из архива с учётом его собственной кодировки.
 *
 * EPUB-конвертеры (особенно старые) пишут внутренние документы в
 * `windows-1251` и объявляют это в прологе. `readText` читает как UTF-8, и
 * пролог игнорировался — текст книги превращался в кракозябры. Пролог читаем
 * как latin1 (однобайтовый, декларация ASCII) и декодируем документ им же.
 */
async function readDocument(archive: ZipArchive, path: string): Promise<string> {
  const bytes = await archive.readBytes(path);
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048));
  const declared = encodingFromProlog(head);
  if (declared && declared !== 'utf-8') {
    try {
      return new TextDecoder(declared).decode(bytes);
    } catch {
      // Неизвестная кодировка — читаем как раньше, как UTF-8.
    }
  }
  return archive.readText(path);
}

/** Значение атрибута в строке тега. */
function attr(tag: string, name: string): string {
  const match = tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
  return match ? decodeEntities(match[1]).trim() : '';
}

/** Абсолютный путь внутри архива (OPF-пути относительны корня архива). */
function resolvePath(base: string, href: string): string {
  const clean = href.split('#')[0];
  if (!clean) return '';
  if (clean.startsWith('/')) return clean.slice(1);
  const baseParts = base.split('/').slice(0, -1);
  for (const part of clean.split('/')) {
    if (part === '..') baseParts.pop();
    else if (part !== '.' && part !== '') baseParts.push(part);
  }
  return baseParts.join('/');
}

/** Путь OPF из `META-INF/container.xml`. */
function readRootfile(container: string): string {
  const match = container.match(/<rootfile\b[^>]*>/i);
  return match ? attr(match[0], 'full-path') : '';
}

interface ManifestItem {
  id: string;
  href: string;
  mediaType: string;
  properties: string;
}

/** `manifest` OPF: id → путь внутри архива. */
function readManifest(opf: string, opfPath: string): {
  items: ManifestItem[];
  spine: string[];
  title: string;
} {
  const items: ManifestItem[] = [];
  for (const match of opf.matchAll(/<item\b[^>]*>/gi)) {
    const tag = match[0];
    const id = attr(tag, 'id');
    const href = attr(tag, 'href');
    if (!id || !href) continue;
    items.push({
      id,
      href: resolvePath(opfPath, href),
      mediaType: attr(tag, 'media-type'),
      properties: attr(tag, 'properties'),
    });
  }

  const spine: string[] = [];
  for (const match of opf.matchAll(/<itemref\b[^>]*>/gi)) {
    const idref = attr(match[0], 'idref');
    if (idref) spine.push(idref);
  }

  const title = collapse(decodeEntities((opf.match(/<dc:title\b[^>]*>([\s\S]*?)<\/dc:title\s*>/i) ?? [])[1] ?? ''));

  return { items, spine, title };
}

/** Оглавление `toc.ncx`: путь документа → подпись. */
function readNcxToc(ncx: string, ncxPath: string): Map<string, string> {
  const toc = new Map<string, string>();
  for (const match of ncx.matchAll(/<navPoint\b[\s\S]*?<\/navPoint\s*>/gi)) {
    const block = match[0];
    const label = collapse(decodeEntities((block.match(/<text\b[^>]*>([\s\S]*?)<\/text\s*>/i) ?? [])[1] ?? ''));
    const src = attr((block.match(/<content\b[^>]*>/i) ?? [''])[0], 'src');
    if (!label || !src) continue;
    const path = resolvePath(ncxPath, src);
    if (path && !toc.has(path)) toc.set(path, label);
  }
  return toc;
}

/** Оглавление EPUB 3 (`nav`): путь документа → подпись. */
function readNavToc(navHtml: string, navPath: string): Map<string, string> {
  const toc = new Map<string, string>();
  const navMatch = navHtml.match(/<nav\b[^>]*epub:type\s*=\s*["']toc["'][\s\S]*?<\/nav\s*>/i)
    ?? navHtml.match(/<nav\b[\s\S]*?<\/nav\s*>/i);
  if (!navMatch) return toc;
  for (const match of navMatch[0].matchAll(/<a\b[^>]*>([\s\S]*?)<\/a\s*>/gi)) {
    const href = attr((match[0].match(/^<a\b[^>]*>/i) ?? [''])[0], 'href');
    const label = collapse(decodeEntities(match[1].replace(/<[^>]*>/g, ' ')));
    if (!href || !label) continue;
    const path = resolvePath(navPath, href);
    if (path && !toc.has(path)) toc.set(path, label);
  }
  return toc;
}

/**
 * Читает EPUB-архив. Бросает `BookImportError('epub-broken'|'epub-unsupported')`:
 * мастер показывает текст ошибки инлайном.
 */
export async function parseEpub(buffer: ArrayBuffer, options: EpubParseOptions): Promise<ParsedManuscript> {
  const warnings: ParseWarning[] = [];

  const archive = await readZip(buffer).catch((error: unknown): never => {
    if (error instanceof ZipReadError) throw new BookImportError('epub-broken', error.message);
    throw error;
  });

  // Защищённый EPUB: текст зашифрован, и без ключа читать нечего. Говорим это
  // прямо, а не отдаём автору пустую книгу или «архив повреждён».
  if (archive.has('META-INF/encryption.xml')) {
    throw new BookImportError(
      'epub-unsupported',
      'Файл защищён DRM: текст зашифрован и не может быть прочитан.'
    );
  }

  const containerPath = 'META-INF/container.xml';
  if (!archive.has(containerPath)) {
    throw new BookImportError('epub-broken');
  }

  const opfPath = readRootfile(await archive.readText(containerPath));
  const fallbackOpf = opfPath || archive.namesBySuffix('.opf')[0];
  if (!fallbackOpf || !archive.has(fallbackOpf)) {
    throw new BookImportError('epub-broken', 'В архиве нет OPF-описания книги.');
  }

  const opf = await archive.readText(fallbackOpf);
  const { items, spine, title } = readManifest(opf, fallbackOpf);

  // Оглавление: EPUB 3 `nav` приоритетнее `toc.ncx` — оно ближе к читалке.
  let toc = new Map<string, string>();
  const navItem = items.find(item => item.properties.split(/\s+/).includes('nav'));
  if (navItem && archive.has(navItem.href)) {
    toc = readNavToc(await readDocument(archive, navItem.href), navItem.href);
  }
  if (toc.size === 0) {
    const ncxItem = items.find(item => item.mediaType.includes('ncx'));
    if (ncxItem && archive.has(ncxItem.href)) {
      toc = readNcxToc(await readDocument(archive, ncxItem.href), ncxItem.href);
    }
  }

  const byId = new Map(items.map(item => [item.id, item]));
  const documents: ManifestItem[] = spine
    .map(idref => byId.get(idref))
    .filter((item): item is ManifestItem => !!item && (item.mediaType.includes('html') || item.href.endsWith('.xhtml') || item.href.endsWith('.html')));

  // Spine может быть пустым (битые конвертеры) — тогда читаем все XHTML подряд.
  const orderedDocs =
    documents.length > 0
      ? documents
      : items.filter(item => /\.(x?html?)$/i.test(item.href));

  const sections: ParsedChapter[] = [];

  for (const doc of orderedDocs) {
    if (!archive.has(doc.href)) continue;
    const html = await readDocument(archive, doc.href);
    const docSections = splitHtmlSections(html).filter(section => section.text.trim().length > 0);
    const tocTitle = toc.get(doc.href) ?? '';
    if (docSections.length === 0) continue;

    // В документе несколько заголовков — каждый становится секцией; оглавление
    // даёт название только первой (остальные берут своё из `<hN>`).
    docSections.forEach((section, index) => {
      sections.push({
        title: section.title || (index === 0 ? tocTitle : ''),
        text: section.text,
      });
    });
  }

  if (sections.length === 0) {
    // Ни одного XHTML с текстом: пробуем прочитать всё содержимое архива разом.
    for (const doc of orderedDocs) {
      if (!archive.has(doc.href)) continue;
      const text = htmlToText(await readDocument(archive, doc.href));
      if (text) sections.push({ title: toc.get(doc.href) ?? '', text });
    }
  }

  const { chapters, warnings: parsedWarnings, markup } = splitChapters(sectionsToHeadingText(sections), {
    format: 'epub',
    fallbackFirstTitle: title || stripExtension(options.fileName),
  });
  warnings.push(...parsedWarnings);
  if (chapters.length === 0) {
    warnings.push(warning('empty-document', 'В EPUB не нашлось текста книги.'));
  }

  return {
    format: 'epub',
    fileName: options.fileName,
    suggestedTitle: title || stripExtension(options.fileName),
    chapters,
    markup,
    warnings,
    bytes: options.bytes,
    chars: chapters.reduce((sum, chapter) => sum + chapter.text.length, 0),
  };
}
