import { Book } from '../types/book';
import type { BookAsset } from '../types/cover';
import { parseImageMarker } from './editorMarkup';
import {
  exportBookAsHtml,
  exportBookAsMarkdown,
  exportBookAsTxt,
  slugifyTitle,
  type ExportAssets,
} from './exportHelpers';
import { buildFb2 } from './fb2Export';
import { buildEpub } from './epubExport';
import { buildDocx } from './docxExport';
import { mainlineChapters } from './narrativeGraph';
import { getAsset } from './storage/assetStore';
import { renderCoverPng } from './coverRender';
import { bibleSections } from './bibleSections';

/**
 * Формат выгрузки готового текста (JSON-бэкап книги — отдельная сущность).
 * EPUB — бинарный архив, поэтому у артефакта есть `bytes` вместо `content`.
 */
export type ManuscriptFormat = 'markdown' | 'txt' | 'html' | 'fb2' | 'epub' | 'docx';

interface ManuscriptExportOptions {
  /** Дописать раздел «Библия мира» (персонажи, локации, предметы, сюжеты). */
  includeBible?: boolean;
  /**
   * Выгрузить и вариантные главы (ветки нелинейного сюжета). По умолчанию —
   * `false`: выгружается основная линия, «одна история, один финал». Вариант
   * нужен только автору, который осознанно собирает черновик веток.
   */
  includeVariants?: boolean;
  /** Индекс (с 1) для уникализации имени файла при пакетной выгрузке. */
  index?: number;
  /**
   * Печатать ли сноски (HTML/PDF). По умолчанию `true`; `false` убирает метки и
   * блок сносок — выбор автора в «Печать / PDF».
   */
  includeFootnotes?: boolean;
  /**
   * Вложения книги: иллюстрации глав и обложка. Необязательны — без них
   * выгрузка остаётся текстовой, а маркеры иллюстраций превращаются в пометки.
   * Собирает их `buildManuscriptExportWithAssets` (чтение асинхронное).
   */
  assets?: ExportAssets;
  /** Обложка с вписанным текстом (`data:`-URI) — читалки не умеют CSS-наложение. */
  coverUri?: string;
}

export interface ManuscriptArtifact {
  /** Текстовое содержимое (нет у бинарных форматов вроде EPUB). */
  content?: string;
  /** Бинарное содержимое (EPUB). */
  bytes?: Uint8Array;
  filename: string;
  mime: string;
}

function bibleMarkdown(book: Book): string {
  const sections = bibleSections(book);
  if (sections.length === 0) return '';
  const lines: string[] = ['', '---', '', '## Библия мира', ''];
  for (const section of sections) {
    lines.push(`### ${section.title}`, '');
    for (const entry of section.entries) {
      lines.push(`- **${entry.name}**${entry.text ? ` — ${entry.text}` : ''}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

function bibleTxt(book: Book): string {
  const sections = bibleSections(book);
  if (sections.length === 0) return '';
  const lines: string[] = ['', '', '='.repeat(50), 'БИБЛИЯ МИРА', '='.repeat(50)];
  for (const section of sections) {
    lines.push('', section.title.toUpperCase());
    for (const entry of section.entries) {
      lines.push(`  • ${entry.name}${entry.text ? ` — ${entry.text}` : ''}`);
    }
  }
  return lines.join('\n');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function bibleHtml(book: Book): string {
  const sections = bibleSections(book);
  if (sections.length === 0) return '';
  const body = sections
    .map(section => {
      const items = section.entries
        .map(
          entry =>
            `        <li><strong>${escapeHtml(entry.name)}</strong>${
              entry.text ? ` — ${escapeHtml(entry.text)}` : ''
            }</li>`
        )
        .join('\n');
      return `      <h3>${escapeHtml(section.title)}</h3>\n      <ul>\n${items}\n      </ul>`;
    })
    .join('\n');
  return `    <section class="bible">\n      <h2>Библия мира</h2>\n${body}\n    </section>\n`;
}

/**
 * Собирает артефакт выгрузки рукописи для выбранного формата. Единая точка для
 * мастера «Импорт и экспорт» и любых будущих вызывающих.
 */
export function buildManuscriptExport(
  book: Book,
  format: ManuscriptFormat,
  options: ManuscriptExportOptions = {}
): ManuscriptArtifact {
  const slug = slugifyTitle(book, { index: options.index });
  // Ветки — исключение из «как в книге»: рукопись по умолчанию — основная линия
  // в порядке чтения. Фильтр стоит здесь, на единственном входе выгрузки,
  // поэтому форматы (txt/md/html/fb2/epub) не знают о ветках вовсе.
  const source = options.includeVariants ? book : mainlineOnly(book);

  switch (format) {
    case 'txt':
      return {
        content: exportBookAsTxt(source) + (options.includeBible ? bibleTxt(book) : ''),
        filename: `${slug}.txt`,
        mime: 'text/plain',
      };

    case 'html': {
      const base = exportBookAsHtml(source, {
        assets: options.assets,
        coverUri: options.coverUri,
        includeFootnotes: options.includeFootnotes,
      });
      const content = options.includeBible
        ? base.replace('</main>', `${bibleHtml(book)}  </main>`)
        : base;
      return { content, filename: `${slug}.html`, mime: 'text/html' };
    }

    case 'fb2':
      return {
        content: buildFb2(source, {
          assets: options.assets,
          coverUri: options.coverUri,
          includeBible: options.includeBible,
        }),
        filename: `${slug}.fb2`,
        mime: 'application/fb2+xml',
      };

    case 'epub':
      return {
        bytes: buildEpub(source, {
          assets: options.assets,
          coverUri: options.coverUri,
          includeBible: options.includeBible,
        }),
        filename: `${slug}.epub`,
        mime: 'application/epub+zip',
      };

    case 'docx':
      return {
        bytes: buildDocx(source, { includeBible: options.includeBible }),
        filename: `${slug}.docx`,
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      };

    case 'markdown':
    default:
      return {
        content: exportBookAsMarkdown(source) + (options.includeBible ? bibleMarkdown(book) : ''),
        filename: `${slug}.md`,
        mime: 'text/markdown',
      };
  }
}

/**
 * Собрать вложения книги для выгрузки: иллюстрации и обложку.
 *
 * Чтение асинхронное (байты лежат отдельным store), поэтому функция отдельная:
 * `buildManuscriptExport` остаётся синхронным и чистым, а вызывающие, которым
 * нужны картинки, зовут этот вариант. Обложка композируется canvas-ом — если
 * canvas недоступен, выгрузка просто уйдёт без неё.
 */
export async function buildManuscriptExportWithAssets(
  book: Book,
  format: ManuscriptFormat,
  options: ManuscriptExportOptions = {}
): Promise<ManuscriptArtifact> {
  const assets: ExportAssets = new Map<string, BookAsset>();
  const wantAssets = format === 'html' || format === 'fb2' || format === 'epub';

  if (wantAssets) {
    const ids = new Set<string>();
    for (const chapter of book.chapters) {
      for (const line of (chapter.content ?? '').split('\n')) {
        const marker = parseImageMarker(line);
        if (marker) ids.add(marker.assetId);
      }
    }
    if (book.cover?.assetId) ids.add(book.cover.assetId);
    for (const id of ids) {
      const asset = await getAsset(book.id, id);
      if (asset) assets.set(asset.id, asset);
    }
  }

  let coverUri: string | undefined;
  if (wantAssets && book.cover?.assetId) {
    const coverAsset = assets.get(book.cover.assetId);
    coverUri = (await renderCoverPng(book.cover, coverAsset)) ?? undefined;
  }

  return buildManuscriptExport(book, format, { ...options, assets, coverUri });
}

/** Книга без вариантных глав: основная линия в порядке чтения графа. */
function mainlineOnly(book: Book): Book {
  if (!(book.branches?.length ?? 0) && !book.chapters.some(ch => ch.branchId)) return book;
  return { ...book, chapters: mainlineChapters(book) };
}
