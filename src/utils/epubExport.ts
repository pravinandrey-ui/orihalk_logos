import { Book, Chapter } from '../types/book';
import type { BookTerm } from '../types/glossary';
import type { ExportAssets } from './exportHelpers';
import { escapeXml } from './fb2Export';
import type { Footnote } from './footnotes';
import { parseMarkupBlocks, type InlineRun, type MarkupBlock } from './markupBlocks';
import { exportStoryGroups } from './storyExport';
import { bibleSections } from './bibleSections';
import { buildZip, type ZipEntry } from './zip';

/**
 * Генератор EPUB (EPUB 2) без внешних зависимостей — собирается своим
 * store-only ZIP-писателем (`zip.ts`). Чистый модуль: без React и сторов.
 *
 * `mimetype` идёт первой записью и без сжатия (требование спецификации);
 * остальное — `META-INF/container.xml`, `OEBPS/content.opf`, `toc.ncx`,
 * таблица стилей, по XHTML-файлу на главу и `text/glossary.xhtml` со словарём
 * (только если термины есть).
 *
 * Разметку разбирает `utils/markupBlocks.ts` — тот же разбор, что у HTML и FB2:
 * жирный, курсив, подчёркивание, системные блоки, цитаты, списки, разрыв сцены,
 * сноски и эпиграф становятся настоящими тегами XHTML, а не сырыми `**`.
 *
 * Изображения (обложка и иллюстрации глав) едут отдельными файлами архива:
 * читалки не умеют CSS-наложение текста на картинку, поэтому обложка приходит
 * уже с вписанным текстом (`utils/coverRender.ts`). Автор остаётся пустым — в
 * модели `Book` нет поля автора (см. docs/TRANSFER_AUDIT.md).
 */

const STYLE_CSS = `body { font-family: Georgia, 'Literata', serif; line-height: 1.6; }
h1, h2 { line-height: 1.25; }
p { margin: 0 0 1em; text-indent: 1.4em; }
.chapter-title { text-indent: 0; }
.cover { margin: 0; padding: 0; text-align: center; }
.cover img { max-width: 100%; height: auto; }
figure { margin: 1.4em 0; text-align: center; }
figure img { max-width: 100%; height: auto; }
figcaption { font-size: 0.85em; font-style: italic; color: #666; margin-top: 0.4em; }
.figure-lost { border: 1px dashed #999; padding: 1em; font-size: 0.85em; color: #666; }
.system { font-family: monospace; color: #3b3b8f; background: #eef2ff; padding: 4px 8px; text-indent: 0; }
blockquote { margin: 0 0 1.4em; padding-left: 1em; border-left: 3px solid #a7b6e8; font-style: italic; }
blockquote.epigraph { text-indent: 0; }
blockquote.epigraph footer { text-align: right; font-style: normal; font-size: 0.9em; color: #666; }
ul { margin: 0 0 1.4em 1.4em; }
hr.scene-break { width: 40%; margin: 1.6em auto; border: 0; border-top: 2px solid #bbb; }
aside[epub|type~='footnote'] { font-size: 0.9em; border-top: 1px solid #ddd; margin-top: 1.6em; }
.footnote-ref { font-size: 0.75em; }
.glossary dt { font-weight: bold; margin-top: 0.8em; }
.glossary dd { margin: 0 0 0.4em; }
`;

/** Реестр картинок EPUB: id вложения → файл архива. */
interface EpubImages {
  assets?: ExportAssets;
  ids: Map<string, string>;
  files: Array<{ id: string; href: string; mime: string; assetId: string }>;
}

/** Расширение файла по mime — читалки ориентируются на него. */
function imageExtension(mime: string): string {
  return mime === 'image/png' ? 'png' : 'jpg';
}

/** Зарегистрировать картинку и получить её путь внутри архива. */
function registerEpubImage(images: EpubImages, assetId: string): string | null {
  const asset = images.assets?.get(assetId);
  if (!asset) return null;
  const existing = images.ids.get(assetId);
  if (existing) return existing;
  const id = `img-${images.ids.size + 1}`;
  const href = `images/${id}.${imageExtension(asset.mime)}`;
  images.ids.set(assetId, href);
  images.files.push({ id, href, mime: asset.mime, assetId });
  return href;
}

/**
 * Строчные фрагменты → XHTML.
 *
 * Сноска — `epub:type="noteref"`: читалки делают её кликабельной и открывают
 * сноску из конца главы. Номер берётся из перенумерованной разметки, поэтому
 * дыр «1, 3» не бывает.
 */
function runsToXhtml(runs: InlineRun[]): string {
  return runs
    .map(run => {
      if (run.kind === 'footnote') {
        return `<a class="footnote-ref" epub:type="noteref" href="#fn-${run.number}" id="fnref-${run.number}">${run.number}</a>`;
      }
      let out = escapeXml(run.text);
      for (const style of [...run.styles].reverse()) {
        if (style === 'bold') out = `<strong>${out}</strong>`;
        else if (style === 'italic') out = `<em>${out}</em>`;
        else if (style === 'underline') out = `<span class="underline">${out}</span>`;
        else out = `<span class="system">${out}</span>`;
      }
      return out;
    })
    .join('');
}

/** Один блок разметки → XHTML с отступом `inner`. */
function blockToXhtml(block: MarkupBlock, images: EpubImages): string[] {
  switch (block.kind) {
    case 'paragraph':
      return [`    <p>${block.lines.map(runsToXhtml).join('<br/>')}</p>`];
    case 'quote':
      return [
        '    <blockquote>',
        ...block.lines.map(line => `      <p>${runsToXhtml(line)}</p>`),
        '    </blockquote>',
      ];
    case 'list':
      return [
        '    <ul>',
        ...block.items.map(item => `      <li>${runsToXhtml(item)}</li>`),
        '    </ul>',
      ];
    case 'scene':
      return ['    <hr class="scene-break" />'];
    case 'system':
      return [`    <p class="system">${runsToXhtml(block.runs)}</p>`];
    case 'image': {
      const href = registerEpubImage(images, block.marker.assetId);
      const caption = block.marker.caption
        ? `\n      <figcaption>${escapeXml(block.marker.caption)}</figcaption>`
        : '';
      if (href) {
        return [
          `    <figure>\n      <img src="${href}" alt="${escapeXml(
            block.marker.caption
          )}" />${caption}\n    </figure>`,
        ];
      }
      return [
        `    <div class="figure-lost">Иллюстрация потеряна — файл не найден в хранилище${caption}</div>`,
      ];
    }
  }
}

/**
 * Тело главы: блоки разметки. Маркер иллюстрации становится `figure` с
 * картинкой из архива, а без файла — честной пометкой о потере.
 */
function chapterBody(chapter: Chapter, images: EpubImages, notes: Footnote[]): string {
  const parsed = parseMarkupBlocks(chapter.content);
  notes.push(...parsed.footnotes);
  const out = parsed.blocks.flatMap(block => blockToXhtml(block, images));
  if (out.length === 0) out.push('    <p>Текст главы не написан.</p>');
  return out.join('\n');
}

/** Эпиграф главы: `blockquote.epigraph` с подписью в `footer`. */
function epigraphXhtml(chapter: Chapter): string {
  const epigraph = chapter.epigraph;
  if (!epigraph?.text) return '';
  const paragraphs = epigraph.text
    .split('\n')
    .map(line => `      <p>${escapeXml(line)}</p>`)
    .join('\n');
  const footer = epigraph.source
    ? `\n      <footer>— ${escapeXml(epigraph.source)}</footer>`
    : '';
  return `\n    <blockquote class="epigraph">\n${paragraphs}${footer}\n    </blockquote>`;
}

/** Сноски главы — в её собственном файле: читалка не прыгает через полкниги. */
function footnotesXhtml(notes: Footnote[]): string {
  if (notes.length === 0) return '';
  const items = notes
    .map(
      note =>
        `    <aside epub:type="footnote" id="fn-${note.number}">\n      <p><a href="#fnref-${note.number}">${note.number}.</a> ${escapeXml(
          note.text
        )}</p>\n    </aside>`
    )
    .join('\n');
  return `\n    <hr />\n${items}`;
}

function chapterXhtml(chapter: Chapter, images: EpubImages): string {
  const notes: Footnote[] = [];
  const body = chapterBody(chapter, images, notes);
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ru" lang="ru">
  <head>
    <meta charset="utf-8" />
    <title>${escapeXml(chapter.title || 'Без названия')}</title>
    <link rel="stylesheet" type="text/css" href="style.css" />
  </head>
  <body>
    <h2 class="chapter-title">${escapeXml(chapter.title || 'Без названия')}</h2>${epigraphXhtml(
    chapter
  )}
${body}${footnotesXhtml(notes)}
  </body>
</html>
`;
}

/** Приложение «Словарь» отдельным файлом архива — только если термины есть. */
function glossaryXhtml(terms: BookTerm[]): string {
  const items = terms
    .map(
      term =>
        `    <dt>${escapeXml(term.term)}</dt>\n    <dd>${escapeXml(term.definition)}</dd>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ru" lang="ru">
  <head>
    <meta charset="utf-8" />
    <title>Словарь</title>
    <link rel="stylesheet" type="text/css" href="style.css" />
  </head>
  <body>
    <h2 class="chapter-title">Словарь</h2>
    <dl class="glossary">
${items}
    </dl>
  </body>
</html>
`;
}

/** Приложение «Библия мира» отдельным файлом архива — только если есть сущности. */
function bibleXhtml(book: Book): string {
  const sections = bibleSections(book);
  const body = sections
    .map(section => {
      const items = section.entries
        .map(
          entry =>
            `      <li><strong>${escapeXml(entry.name)}</strong>${
              entry.text ? ` — ${escapeXml(entry.text)}` : ''
            }</li>`
        )
        .join('\n');
      return `    <h3>${escapeXml(section.title)}</h3>\n    <ul>\n${items}\n    </ul>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ru" lang="ru">
  <head>
    <meta charset="utf-8" />
    <title>Библия мира</title>
    <link rel="stylesheet" type="text/css" href="style.css" />
  </head>
  <body>
    <h2 class="chapter-title">Библия мира</h2>
${body}
  </body>
</html>
`;
}

function containerXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />
  </rootfiles>
</container>
`;
}

function contentOpf(
  book: Book,
  chapterCount: number,
  images: EpubImages,
  hasCover: boolean,
  hasGlossary: boolean,
  hasBible: boolean
): string {
  const manifestItems = [
    '    <item id="style" href="style.css" media-type="text/css" />',
    '    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml" />',
    ...(hasCover
      ? ['    <item id="cover-image" href="cover.png" media-type="image/png" />']
      : []),
    ...(hasCover
      ? ['    <item id="cover" href="cover.xhtml" media-type="application/xhtml+xml" />']
      : []),
    ...images.files.map(
      file => `    <item id="${file.id}" href="${file.href}" media-type="${file.mime}" />`
    ),
    ...Array.from(
      { length: chapterCount },
      (_, i) => `    <item id="chapter-${i + 1}" href="chapter-${i + 1}.xhtml" media-type="application/xhtml+xml" />`
    ),
    ...(hasGlossary
      ? ['    <item id="glossary" href="glossary.xhtml" media-type="application/xhtml+xml" />']
      : []),
    ...(hasBible
      ? ['    <item id="bible" href="bible.xhtml" media-type="application/xhtml+xml" />']
      : []),
  ].join('\n');
  const spineItems = [
    ...(hasCover ? ['    <itemref idref="cover" />'] : []),
    ...Array.from(
      { length: chapterCount },
      (_, i) => `    <itemref idref="chapter-${i + 1}" />`
    ),
    ...(hasGlossary ? ['    <itemref idref="glossary" />'] : []),
    ...(hasBible ? ['    <itemref idref="bible" />'] : []),
  ].join('\n');

  const date = book.createdAt ? new Date(book.createdAt).toISOString().slice(0, 10) : '';
  // Аннотация и жанр — стандартные поля OPF: без них читалка показывает
  // «без описания», хотя книга их знает.
  const description = book.synopsis?.trim()
    ? `    <dc:description>${escapeXml(book.synopsis.trim())}</dc:description>\n`
    : '';
  const subject = book.genre?.trim()
    ? `    <dc:subject>${escapeXml(book.genre.trim())}</dc:subject>\n`
    : '';

  return `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:title>${escapeXml(book.title || 'Без названия')}</dc:title>
    <dc:language>ru</dc:language>
    <dc:identifier id="bookid">urn:uuid:${escapeXml(book.id || 'book')}</dc:identifier>
${subject}${description}${date ? `    <dc:date>${date}</dc:date>\n` : ''}${hasCover ? '    <meta name="cover" content="cover-image" />\n' : ''}  </metadata>
  <manifest>
${manifestItems}
  </manifest>
  <spine toc="ncx">
${spineItems}
  </spine>
</package>
`;
}

/** Титульная страница обложки: только картинка, текст уже впечатан в неё. */
function coverXhtml(title: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ru" lang="ru">
  <head>
    <meta charset="utf-8" />
    <title>${escapeXml(title || 'Обложка')}</title>
    <link rel="stylesheet" type="text/css" href="style.css" />
  </head>
  <body>
    <div class="cover">
      <img src="cover.png" alt="${escapeXml(title || 'Обложка')}" />
    </div>
  </body>
</html>
`;
}

function chapterNavPoint(chapter: Chapter, index: number, playOrder: number, indent: string): string {
  return `${indent}<navPoint id="navPoint-${playOrder}" playOrder="${playOrder}">
${indent}  <navLabel><text>${escapeXml(chapter.title || 'Без названия')}</text></navLabel>
${indent}  <content src="chapter-${index + 1}.xhtml" />
${indent}</navPoint>`;
}

/**
 * Оглавление EPUB. У сборника оно двухуровневое: рассказ → его главы, иначе
 * читалка не покажет границы рассказов в навигации. Словарь — последний пункт.
 */
function tocNcx(book: Book, hasBible = false): string {
  const groups = exportStoryGroups(book);
  const grouped = groups.some(group => group.title);
  let playOrder = 0;

  const navPoints = grouped
    ? groups
        .map(group => {
          playOrder += 1;
          const storyOrder = playOrder;
          const firstIndex = book.chapters.indexOf(group.chapters[0]);
          const children = group.chapters
            .map(chapter => {
              playOrder += 1;
              return chapterNavPoint(chapter, book.chapters.indexOf(chapter), playOrder, '      ');
            })
            .join('\n');
          return `    <navPoint id="navPoint-${storyOrder}" playOrder="${storyOrder}">
      <navLabel><text>${escapeXml(group.title)}</text></navLabel>
      <content src="chapter-${firstIndex + 1}.xhtml" />
${children}
    </navPoint>`;
        })
        .join('\n')
    : book.chapters
        .map((chapter, i) => chapterNavPoint(chapter, i, i + 1, '    '))
        .join('\n');

  const hasGlossary = Boolean(book.terms && book.terms.length > 0);
  const glossaryOrder = playOrder + 1;
  const glossaryNav = hasGlossary
    ? `\n    <navPoint id="navPoint-${glossaryOrder}" playOrder="${glossaryOrder}">
      <navLabel><text>Словарь</text></navLabel>
      <content src="glossary.xhtml" />
    </navPoint>`
    : '';
  const bibleOrder = playOrder + (hasGlossary ? 2 : 1);
  const bibleNav = hasBible
    ? `\n    <navPoint id="navPoint-${bibleOrder}" playOrder="${bibleOrder}">
      <navLabel><text>Библия мира</text></navLabel>
      <content src="bible.xhtml" />
    </navPoint>`
    : '';

  return `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="urn:uuid:${escapeXml(book.id || 'book')}" />
    <meta name="dtb:depth" content="${grouped ? 2 : 1}" />
    <meta name="dtb:totalPageCount" content="0" />
    <meta name="dtb:maxPageNumber" content="0" />
  </head>
  <docTitle><text>${escapeXml(book.title || 'Без названия')}</text></docTitle>
  <navMap>
${navPoints}${glossaryNav}${bibleNav}
  </navMap>
</ncx>
`;
}

/** Байты картинки из base64: бинарные файлы архива не должны ехать текстом. */
function base64Bytes(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** `data:`-URI обложки → байты PNG (обложка всегда композируется в PNG). */
function coverFile(coverUri: string | undefined): Uint8Array | null {
  if (!coverUri) return null;
  const match = /^data:[^;]+;base64,(.+)$/.exec(coverUri);
  if (!match) return null;
  return base64Bytes(match[1]);
}

/**
 * Собирает EPUB-архив книги в виде байтов.
 *
 * `visuals` — вложения: иллюстрации глав картой и готовая обложка (с вписанным
 * текстом), потому что читалки не умеют CSS-наложение.
 */
export function buildEpub(
  book: Book,
  visuals: { assets?: ExportAssets; coverUri?: string; includeBible?: boolean } = {}
): Uint8Array {
  const encode = (value: string) => new TextEncoder().encode(value);
  const chapters = book.chapters;
  const images: EpubImages = { assets: visuals.assets, ids: new Map(), files: [] };
  const terms = book.terms ?? [];

  // Главы собираются до OPF: манифест должен знать все картинки архива.
  const chapterEntries = chapters.map((chapter, i) => ({
    name: `OEBPS/chapter-${i + 1}.xhtml`,
    data: encode(chapterXhtml(chapter, images)),
  }));

  const glossaryEntries: ZipEntry[] = terms.length
    ? [{ name: 'OEBPS/glossary.xhtml', data: encode(glossaryXhtml(terms)) }]
    : [];

  // Библия мира — по запросу и только если есть что показать.
  const hasBible = Boolean(visuals.includeBible) && bibleSections(book).length > 0;
  const bibleEntries: ZipEntry[] = hasBible
    ? [{ name: 'OEBPS/bible.xhtml', data: encode(bibleXhtml(book)) }]
    : [];

  const cover = coverFile(visuals.coverUri);
  const coverEntries: ZipEntry[] = cover
    ? [
        { name: 'OEBPS/cover.png', data: cover },
        { name: 'OEBPS/cover.xhtml', data: encode(coverXhtml(book.title)) },
      ]
    : [];

  const imageEntries: ZipEntry[] = images.files.map(file => {
    const asset = visuals.assets?.get(file.assetId);
    return {
      name: `OEBPS/${file.href}`,
      data: asset ? base64Bytes(asset.data) : new Uint8Array(),
    };
  });

  const entries: ZipEntry[] = [
    // mimetype обязан идти первым и без сжатия — иначе читалки отвергнут архив.
    { name: 'mimetype', data: encode('application/epub+zip') },
    { name: 'META-INF/container.xml', data: encode(containerXml()) },
    {
      name: 'OEBPS/content.opf',
      data: encode(
        contentOpf(book, chapters.length, images, Boolean(cover), terms.length > 0, hasBible)
      ),
    },
    { name: 'OEBPS/toc.ncx', data: encode(tocNcx(book, hasBible)) },
    { name: 'OEBPS/style.css', data: encode(STYLE_CSS) },
    ...coverEntries,
    ...imageEntries,
    ...chapterEntries,
    ...glossaryEntries,
    ...bibleEntries,
  ];

  return buildZip(entries);
}
