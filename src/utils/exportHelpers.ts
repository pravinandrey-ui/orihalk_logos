import { Book, Chapter } from '../types/book';
import type { BookTerm } from '../types/glossary';
import { assetDataUri, type BookAsset } from '../types/cover';
import { editorMarkupToHtml, imageMarkersToText, stripEditorMarkup } from './editorMarkup';
import { countFootnotes, renumberFootnotes } from './footnotes';
import { exportStoryGroups } from './storyExport';

/**
 * Вложения выгрузки: id → картинка. Форматы, которые умеют изображения,
 * получают карту; «плоские» (TXT/Markdown) обходятся текстовой пометкой.
 */
export type ExportAssets = Map<string, BookAsset>;

interface ExportVisualOptions {
  assets?: ExportAssets;
  /** Готовая обложка (с вписанным текстом) — `data:`-URI. */
  coverUri?: string;
  /** `false` — печать/PDF без сносок (метки и пояснения убираются). */
  includeFootnotes?: boolean;
}

/** Резолвер картинки для HTML-сборки: id вложения → `data:`-URI. */
function exportImageResolver(assets: ExportAssets | undefined) {
  return (assetId: string): string | undefined => {
    const asset = assets?.get(assetId);
    return asset ? assetDataUri(asset) : undefined;
  };
}

/**
 * Выгрузка книги. Авторская разметка (`*…*`, `**…**`, `__…__`, `> `, `[[…]]`)
 * живёт в тексте главы, поэтому выгрузки её снимают: TXT/Markdown получают
 * чистый текст, HTML — настоящие теги вместо звёздочек.
 */

/**
 * Имя файла книги для выгрузки: пробелы → `_`, вырезаем символы, недопустимые
 * в именах файлов. `index` (начиная с 1) добавляет суффикс — при пакетной
 * выгрузке одинаковые названия книг больше не дают совпадающих имён.
 */
export function slugifyTitle(book: Book, options: { index?: number } = {}): string {
  const base =
    (book.title || 'book')
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80) || 'book';
  return options.index && options.index > 0 ? `${base}_${options.index}` : base;
}

export function downloadFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  triggerDownload(blob, filename);
}

/** Скачивание бинарного артефакта (например, EPUB) без порчи байтов. */
function downloadBytes(bytes: Uint8Array, filename: string, mimeType: string): void {
  // `slice()` вместо исходного вида: `BlobPart` требует `ArrayBuffer`-владельца
  // (`Uint8Array<ArrayBuffer>`), а байты приходят обобщёнными. Копия здесь — цена
  // типизации, а не лишняя работа: размер артефакта ограничен одной книгой.
  const blob = new Blob([bytes.slice()], { type: mimeType });
  triggerDownload(blob, filename);
}

/**
 * Скачивание артефакта выгрузки: текст → `downloadFile`, байты → `downloadBytes`.
 * Единая точка для мастера и быстрого экспорта с карточки.
 */
export function downloadArtifact(artifact: {
  content?: string;
  bytes?: Uint8Array;
  filename: string;
  mime: string;
}): void {
  if (artifact.bytes) {
    downloadBytes(artifact.bytes, artifact.filename, artifact.mime);
    return;
  }
  downloadFile(artifact.content ?? '', artifact.filename, artifact.mime);
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Текст главы для «плоских» выгрузок: сноски перенумерованы, разметка снята,
 * место иллюстрации — строкой `[Иллюстрация: подпись]`.
 *
 * Перенумерация идёт по локальной копии: книга не переписывается, но читатель
 * не видит дыр «1, 3» после удаления сноски.
 */
function flatChapterText(chapter: Chapter): string {
  return stripEditorMarkup(imageMarkersToText(renumberFootnotes(chapter.content)));
}

/** Эпиграф главы строками — общий вид для TXT и Markdown. */
function epigraphLines(chapter: Chapter): string[] {
  const epigraph = chapter.epigraph;
  if (!epigraph?.text) return [];
  return epigraph.text.split('\n');
}

/** Приложение «Словарь» для плоских выгрузок: только если термины есть. */
function flatGlossary(terms: BookTerm[] | undefined): string[] {
  if (!terms || terms.length === 0) return [];
  const lines: string[] = ['', 'СЛОВАРЬ', '='.repeat(50), ''];
  for (const term of terms) lines.push(`${term.term} — ${term.definition}`);
  return lines;
}

export function exportBookAsTxt(book: Book): string {
  const parts: string[] = [];
  parts.push(book.title.toUpperCase());
  if (book.genre) parts.push(`Жанр: ${book.genre}`);
  if (book.synopsis) parts.push(`\nСинопсис:\n${book.synopsis}\n`);
  parts.push('='.repeat(50) + '\n');

  // Сборник выгружается рассказами: заголовок рассказа отделяет его главы.
  for (const group of exportStoryGroups(book)) {
    if (group.title) parts.push(`\n\n=== ${group.title} ===\n`);
    for (const chapter of group.chapters) {
      parts.push(`\n\n--- ${chapter.title} ---\n\n`);
      const epigraph = epigraphLines(chapter);
      if (epigraph.length > 0) {
        parts.push(epigraph.map(line => `    ${line}`).join('\n'));
        if (chapter.epigraph?.source) parts.push(`    — ${chapter.epigraph.source}`);
        parts.push('');
      }
      // Иллюстрация в TXT не вставится, но её место в структуре главы остаётся
      // видимым: `[Иллюстрация: подпись]` вместо молчаливой дыры.
      parts.push(flatChapterText(chapter) || '(текст главы не написан)');
    }
  }

  parts.push(...flatGlossary(book.terms));
  return parts.join('\n');
}

/**
 * Якорь Markdown в стиле GitHub: строчные буквы, без пунктуации, пробелы —
 * дефисами. `encodeURIComponent` давал `%D0%B3...`, и ссылки оглавления не
 * совпадали с якорями заголовков в большинстве просмотрщиков.
 */
function markdownAnchor(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function exportBookAsMarkdown(book: Book): string {
  const groups = exportStoryGroups(book);
  /** Заголовки рассказов есть только у сборника — главы уходят на уровень ниже. */
  const grouped = groups.some(group => group.title);
  const parts: string[] = [];
  parts.push(`# ${book.title}\n`);
  if (book.genre) parts.push(`**Жанр:** ${book.genre}\n`);
  if (book.synopsis) parts.push(`> ${book.synopsis}\n`);

  parts.push('\n## Оглавление\n');
  // Одинаковые названия глав — обычное дело («Глава 1» в каждом рассказе).
  // GitHub различает их суффиксом `-1`, `-2`; оглавление обязано делать так же.
  const usedAnchors = new Map<string, number>();
  const uniqueAnchor = (title: string): string => {
    const base = markdownAnchor(title) || 'section';
    const seen = usedAnchors.get(base) ?? 0;
    usedAnchors.set(base, seen + 1);
    return seen === 0 ? base : `${base}-${seen}`;
  };
  for (const group of groups) {
    if (group.title) parts.push(`- [${group.title}](#${uniqueAnchor(group.title)})`);
    for (const chapter of group.chapters) {
      const indent = group.title ? '  ' : '';
      parts.push(`${indent}- [${chapter.title}](#${uniqueAnchor(chapter.title)})`);
    }
  }

  parts.push('\n---\n');

  for (const group of groups) {
    if (group.title) parts.push(`\n## ${group.title}\n`);
    for (const chapter of group.chapters) {
      parts.push(`\n${grouped ? '###' : '##'} ${chapter.title}\n`);
      if (chapter.plan) {
        parts.push(`*План главы:* ${chapter.plan}\n`);
      }
      const epigraph = epigraphLines(chapter);
      if (epigraph.length > 0) {
        parts.push(epigraph.map(line => `> ${line}`).join('\n'));
        if (chapter.epigraph?.source) parts.push(`> *— ${chapter.epigraph.source}*`);
        parts.push('');
      }
      parts.push(flatChapterText(chapter) || '*Текст главы ещё не написан.*');
      parts.push('\n\n---\n');
    }
  }

  if (book.terms && book.terms.length > 0) {
    parts.push('\n## Словарь\n');
    for (const term of book.terms) {
      parts.push(`- **${term.term}** — ${term.definition}`);
    }
  }

  return parts.join('\n');
}

function chapterArticleHtml(
  chapter: Chapter,
  heading: 'h2' | 'h3',
  visuals?: ExportVisualOptions,
  footnoteOffset = 0
): string {
  const formattedContent = chapter.content
    ? editorMarkupToHtml(
        chapter.content,
        {
          resolveImage: exportImageResolver(visuals?.assets),
          includeFootnotes: visuals?.includeFootnotes,
        },
        footnoteOffset
      )
    : '<p><em>Текст главы ещё не написан.</em></p>';

  const epigraph = chapter.epigraph;
  const epigraphHtml = epigraph?.text
    ? `
            <blockquote class="epigraph">
              <p>${escapeHtml(epigraph.text).replace(/\n/g, '<br/>')}</p>
              ${epigraph.source ? `<footer>— ${escapeHtml(epigraph.source)}</footer>` : ''}
            </blockquote>`
    : '';

  return `
        <article class="chapter">
          <${heading}>${escapeHtml(chapter.title)}</${heading}>${epigraphHtml}
          <div class="chapter-body">
            ${formattedContent}
          </div>
        </article>
      `;
}

export function exportBookAsHtml(book: Book, visuals: ExportVisualOptions = {}): string {
  const safeTitle = escapeHtml(book.title);
  const safeGenre = escapeHtml(book.genre);
  const safeSynopsis = escapeHtml(book.synopsis);

  const groups = exportStoryGroups(book);
  const grouped = groups.some(group => group.title);

  // Главы сборника живут внутри секции рассказа: заголовок рассказа — `h2`,
  // глава — `h3`; у книги и рассказа разметка прежняя.
  // Сноски нумеруются по главе, а id в общем HTML обязаны быть уникальными:
  // сдвигаем нумерацию каждой следующей главы на число сносок предыдущих.
  let footnoteOffset = 0;
  const chaptersHtml = groups
    .map(group => {
      const articles = group.chapters
        .map(chapter => {
          const html = chapterArticleHtml(
            chapter,
            grouped ? 'h3' : 'h2',
            visuals,
            footnoteOffset
          );
          if (visuals?.includeFootnotes !== false) {
            footnoteOffset += countFootnotes(chapter.content);
          }
          return html;
        })
        .join('\n');
      if (!group.title) return articles;
      return `
        <section class="story">
          <h2 class="story-title">${escapeHtml(group.title)}</h2>
${articles}
        </section>
      `;
    })
    .join('\n');

  const glossaryHtml =
    book.terms && book.terms.length > 0
      ? `
  <section class="glossary">
    <h2>Словарь</h2>
    <dl>
${book.terms
  .map(
    term =>
      `      <dt>${escapeHtml(term.term)}</dt>\n      <dd>${escapeHtml(term.definition)}</dd>`
  )
  .join('\n')}
    </dl>
  </section>`
      : '';

  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <title>${safeTitle}</title>
  <style>
    body {
      font-family: 'Georgia', 'Merriweather', serif;
      line-height: 1.8;
      max-width: 780px;
      margin: 40px auto;
      padding: 0 20px;
      color: #2d3748;
      background: #faf8f5;
    }
    header {
      text-align: center;
      margin-bottom: 60px;
      border-bottom: 2px solid #e2e8f0;
      padding-bottom: 40px;
    }
    h1 {
      font-size: 2.6rem;
      margin-bottom: 10px;
      color: #1a202c;
    }
    .genre {
      font-style: italic;
      color: #718096;
      margin-bottom: 20px;
    }
    .synopsis {
      background: #edf2f7;
      padding: 16px 24px;
      border-left: 4px solid #4a5568;
      border-radius: 4px;
      text-align: left;
      font-size: 0.95rem;
    }
    .chapter {
      margin-bottom: 60px;
    }
    h2 {
      font-size: 1.8rem;
      margin-top: 40px;
      margin-bottom: 20px;
      color: #2b6cb0;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 8px;
    }
    h3 {
      font-size: 1.35rem;
      margin-top: 28px;
      margin-bottom: 14px;
      color: #2b6cb0;
    }
    .story {
      margin-bottom: 48px;
    }
    .story-title {
      margin-top: 56px;
    }
    p {
      margin-bottom: 1.4em;
      text-indent: 1.5em;
    }
    blockquote {
      margin: 0 0 1.4em;
      padding-left: 1.1em;
      border-left: 3px solid #a7b6e8;
      font-style: italic;
      color: #4a5568;
    }
    p.system {
      font-family: 'JetBrains Mono', 'Fira Code', monospace;
      font-size: 0.9em;
      color: #4338ca;
      background: #eef2ff;
      border-radius: 6px;
      padding: 6px 10px;
      text-indent: 0;
    }
    .cover-image {
      display: block;
      width: 100%;
      max-width: 420px;
      margin: 0 auto 32px;
      border-radius: 12px;
      box-shadow: 0 12px 32px rgba(26, 32, 44, 0.22);
    }
    figure.chapter-figure {
      margin: 1.8em 0;
      text-align: center;
    }
    figure.chapter-figure img {
      width: 100%;
      height: auto;
      border-radius: 14px;
    }
    figure.chapter-figure figcaption {
      margin-top: 8px;
      font-size: 0.85em;
      font-style: italic;
      color: #718096;
    }
    .chapter-figure__lost {
      padding: 18px;
      border: 1px dashed #cbd5e0;
      border-radius: 12px;
      font-size: 0.85em;
      color: #718096;
    }
    blockquote.epigraph {
      margin: 0 0 1.8em;
      padding-left: 1.1em;
      border-left: 3px solid #a7b6e8;
      font-style: italic;
      color: #4a5568;
    }
    blockquote.epigraph p {
      text-indent: 0;
      margin-bottom: 0.3em;
    }
    blockquote.epigraph footer {
      text-align: right;
      font-size: 0.85em;
      font-style: normal;
      color: #718096;
    }
    aside.footnotes {
      margin-top: 2em;
      border-top: 1px solid #e2e8f0;
      font-size: 0.9em;
      color: #4a5568;
    }
    aside.footnotes ol {
      padding-left: 1.4em;
    }
    aside.footnotes li {
      margin-bottom: 0.5em;
    }
    ul {
      margin: 0 0 1.4em 1.4em;
    }
    hr.scene-break {
      width: 40%;
      margin: 2em auto;
      border: 0;
      border-top: 2px solid #cbd5e0;
    }
    .glossary {
      margin-top: 64px;
      border-top: 2px solid #e2e8f0;
      padding-top: 24px;
    }
    .glossary dt {
      font-weight: 600;
      margin-top: 0.8em;
    }
    .glossary dd {
      margin: 0 0 0.4em;
      color: #4a5568;
    }
    @media print {
      body { background: white; max-width: 100%; }
      .chapter { page-break-after: always; }
    }
  </style>
</head>
<body>
  <header>
    ${visuals.coverUri ? `<img class="cover-image" src="${escapeHtml(visuals.coverUri)}" alt="${safeTitle}" />` : ''}
    <h1>${safeTitle}</h1>
    <div class="genre">${safeGenre}</div>
    ${book.synopsis ? `<div class="synopsis">${safeSynopsis}</div>` : ''}
  </header>
  <main>
    ${chaptersHtml}${glossaryHtml}
  </main>
</body>
</html>`;
}

function escapeHtml(str: string): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
