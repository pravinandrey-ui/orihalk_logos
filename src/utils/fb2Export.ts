import { Book, Chapter } from '../types/book';
import type { BookTerm } from '../types/glossary';
import { BRAND } from './brand';
import type { ExportAssets } from './exportHelpers';
import type { Footnote } from './footnotes';
import { parseMarkupBlocks, type InlineRun, type MarkupBlock } from './markupBlocks';
import { exportStoryGroups } from './storyExport';
import { bibleSections } from './bibleSections';

/**
 * Генератор FB2 — чистый модуль без React и сторов (легко тестируется).
 *
 * FB2 — XML-формат FictionBook. Собираем минимум, достаточный для чтения в
 * «читалках»: `<description>` с жанром и аннотацией, затем `<body>` с секцией
 * на каждую главу, `<body name="notes">` со сносками и `<body name="glossary">`
 * со словарём книги (если термины есть).
 *
 * Разметку разбирает `utils/markupBlocks.ts` — тот же разбор, что у HTML и
 * EPUB. Отсюда правило: в FB2 не должно быть ни одного сырого `**`, `• ` или
 * `[^1]` — читалка их не понимает, а автор увидит мусор вместо курсива.
 *
 * Известное ограничение: в модели `Book` нет поля автора, поэтому `<author>`
 * остаётся пустым (см. docs/TRANSFER_AUDIT.md). Стилевые ориентиры
 * (`styleConfig.selectedAuthors`) автором произведения не являются.
 */

/** Ключевые слова жанра → код FB2. Порядок важен: специфичные идут раньше. */
const GENRE_KEYWORDS: Array<{ match: string; code: string }> = [
  { match: 'киберпанк', code: 'sf_cyberpunk' },
  { match: 'постапокал', code: 'sf_postapocalyptic' },
  { match: 'антиутоп', code: 'sf_social' },
  { match: 'косм', code: 'sf_space' },
  { match: 'фантаст', code: 'sf' },
  { match: 'фэнтези', code: 'fantasy' },
  { match: 'фентези', code: 'fantasy' },
  { match: 'детектив', code: 'detective' },
  { match: 'триллер', code: 'thriller' },
  { match: 'ужас', code: 'horror' },
  { match: 'мистик', code: 'sf_mystic' },
  { match: 'истор', code: 'historical' },
  { match: 'любовн', code: 'love' },
  { match: 'роман', code: 'love' },
  { match: 'приключ', code: 'adv' },
  { match: 'юмор', code: 'humor' },
  { match: 'биограф', code: 'nonf_biography' },
  { match: 'публицист', code: 'nonf_publicism' },
  { match: 'детск', code: 'children' },
  { match: 'поэз', code: 'poetry' },
  { match: 'проза', code: 'prose_contemporary' },
];

/** Код жанра FB2 по свободному названию жанра книги. */
export function fb2Genre(genre: string | undefined): string {
  const value = (genre || '').toLowerCase();
  for (const rule of GENRE_KEYWORDS) {
    if (value.includes(rule.match)) return rule.code;
  }
  return 'prose_contemporary';
}

/** XML-экранирование текстового узла (атрибутов у нас нет — только узлы). */
export function escapeXml(value: string): string {
  // Управляющие символы (кроме табуляции и переводов строк), запрещённые в
  // XML 1.0: иначе FB2/EPUB не откроется. Фильтр циклом, а не регэкспом, —
  // `no-control-regex` справедливо ругается на такие диапазоны.
  let clean = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) continue;
    clean += char;
  }
  return clean
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Разбивает текст аннотации на параграфы по пустым строкам. */
function paragraphs(text: string): string[] {
  const trimmed = (text || '').trim();
  if (!trimmed) return ['Текст главы не написан.'];
  return trimmed
    .split(/\n\s*\n/)
    .map(block => block.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean);
}

/**
 * Строчные фрагменты → теги FB2.
 *
 * Сноска — ссылка `type="note"` на `<body name="notes">`: в читалке она
 * кликабельна, а номер взят из перенумерованной разметки, поэтому дыр «1, 3» не
 * бывает.
 */
function runsToFb2(runs: InlineRun[], noteOffset = 0): string {
  return runs
    .map(run => {
      if (run.kind === 'footnote') {
        // Нумерация в тексте — по главе, а id в FB2 обязан быть уникальным на
        // весь документ: сдвигаем на число сносок предыдущих глав.
        const number = run.number + noteOffset;
        return `<a l:href="#note-${number}" type="note">${number}</a>`;
      }
      let out = escapeXml(run.text);
      for (const style of [...run.styles].reverse()) {
        if (style === 'bold') out = `<strong>${out}</strong>`;
        else if (style === 'italic') out = `<emphasis>${out}</emphasis>`;
        else if (style === 'underline') out = `<style name="underline">${out}</style>`;
        else out = `<style name="system">${out}</style>`;
      }
      return out;
    })
    .join('');
}

/**
 * Реестр картинок FB2: вложения едут `<binary>` в конце документа, а в тексте
 * стоят ссылки `#img-N`. Один и тот же файл, вставленный дважды, получает одну
 * запись — дублировать base64 в XML незачем.
 */
interface ImageRegistry {
  assets?: ExportAssets;
  ids: Map<string, string>;
  binaries: Array<{ id: string; mime: string; data: string }>;
}

/** Зарегистрировать картинку и вернуть id бинарника (или `null`, если файла нет). */
function registerImage(registry: ImageRegistry, assetId: string): string | null {
  const asset = registry.assets?.get(assetId);
  if (!asset) return null;
  const existing = registry.ids.get(assetId);
  if (existing) return existing;
  const id = `img-${registry.ids.size + 1}`;
  registry.ids.set(assetId, id);
  registry.binaries.push({ id, mime: asset.mime, data: asset.data });
  return id;
}

/** Один блок разметки → разметка FB2. */
function blockToFb2(
  block: MarkupBlock,
  inner: string,
  registry: ImageRegistry,
  noteOffset: number
): string[] {
  switch (block.kind) {
    case 'paragraph':
      return [`${inner}<p>${block.lines.map(line => runsToFb2(line, noteOffset)).join(' ')}</p>`];
    case 'quote':
      return [
        `${inner}<cite>`,
        ...block.lines.map(line => `${inner}  <p>${runsToFb2(line, noteOffset)}</p>`),
        `${inner}</cite>`,
      ];
    case 'list':
      // В FB2 нет элемента списка: пункт остаётся абзацем с тире — типографский
      // знак вместо сырого `• `, который читалка показывает как мусор.
      return block.items.map(item => `${inner}<p>— ${runsToFb2(item, noteOffset)}</p>`);
    case 'scene':
      // FB2 без CSS: пустая строка отделяет, знак разрыва показывает смысл.
      return [`${inner}<empty-line />`, `${inner}<p>* * *</p>`];
    case 'system':
      return [
        `${inner}<p><style name="system">${runsToFb2(block.runs, noteOffset)}</style></p>`,
      ];
    case 'image': {
      const id = registerImage(registry, block.marker.assetId);
      if (id) return [`${inner}<image xlink:href="#${id}" />`];
      const caption = block.marker.caption ? `: ${escapeXml(block.marker.caption)}` : '';
      return [`${inner}<p><emphasis>[Иллюстрация${caption}]</emphasis></p>`];
    }
  }
}

/**
 * Тело главы: блоки разметки. Маркер иллюстрации становится `<image>`, а без
 * файла — текстовой пометкой: потерянная картинка не исчезает из книги молча.
 */
function chapterBody(
  chapter: Chapter,
  inner: string,
  registry: ImageRegistry,
  notes: Footnote[]
): string {
  // Сдвиг = число сносок предыдущих глав: в тексте нумерация остаётся
  // по-главной, а id сносок становится уникальным на весь FB2-документ.
  const noteOffset = notes.length;
  const parsed = parseMarkupBlocks(chapter.content);
  notes.push(...parsed.footnotes.map(note => ({ ...note, number: note.number + noteOffset })));
  const out = parsed.blocks.flatMap(block => blockToFb2(block, inner, registry, noteOffset));
  if (out.length === 0) out.push(`${inner}<p>Текст главы не написан.</p>`);
  return out.join('\n');
}

/** Эпиграф главы: цитата с подписью — отдельным блоком FB2. */
function epigraphXml(chapter: Chapter, inner: string): string {
  const epigraph = chapter.epigraph;
  if (!epigraph?.text) return '';
  const lines = epigraph.text
    .split('\n')
    .map(line => `${inner}  <p>${escapeXml(line)}</p>`)
    .join('\n');
  const author = epigraph.source
    ? `\n${inner}  <text-author>${escapeXml(epigraph.source)}</text-author>`
    : '';
  return `\n${inner}<epigraph>\n${lines}${author}\n${inner}</epigraph>`;
}

/** Секция одной главы: заголовок, эпиграф и абзацы. `indent` — вложенность. */
function chapterSection(
  chapter: Chapter,
  registry: ImageRegistry,
  notes: Footnote[],
  indent = '    '
): string {
  const inner = `${indent}  `;
  const body = chapterBody(chapter, inner, registry, notes);
  return `${indent}<section>\n${inner}<title><p>${escapeXml(
    chapter.title || 'Без названия'
  )}</p></title>${epigraphXml(chapter, inner)}\n${body}\n${indent}</section>`;
}

/** Секция рассказа: заголовок и вложенные секции глав (сборник). */
function storySection(
  title: string,
  chapters: Chapter[],
  registry: ImageRegistry,
  notes: Footnote[]
): string {
  const inner = chapters
    .map(chapter => chapterSection(chapter, registry, notes, '      '))
    .join('\n');
  return `    <section>\n      <title><p>${escapeXml(title)}</p></title>\n${inner}\n    </section>`;
}

/**
 * Приложение сносок: отдельное тело `notes`, на которое ссылаются метки глав.
 * Пустое приложение не печатается вовсе — лишний пустой раздел в читалке.
 */
function notesBody(notes: Footnote[]): string {
  if (notes.length === 0) return '';
  const sections = notes
    .map(
      note =>
        `    <section id="note-${note.number}">\n      <p>${escapeXml(note.text)}</p>\n    </section>`
    )
    .join('\n');
  return `  <body name="notes">\n    <title><p>Примечания</p></title>\n${sections}\n  </body>\n`;
}

/** Приложение «Словарь» — только если термины есть. */
function glossaryBody(terms: BookTerm[] | undefined): string {
  if (!terms || terms.length === 0) return '';
  const items = terms
    .map(
      term =>
        `    <section>\n      <title><p>${escapeXml(term.term)}</p></title>\n      <p>${escapeXml(
          term.definition
        )}</p>\n    </section>`
    )
    .join('\n');
  return `  <body name="glossary">\n    <title><p>Словарь</p></title>\n${items}\n  </body>\n`;
}

/**
 * Приложение «Библия мира» — только если у книги есть сущности. Формат тот же,
 * что у словаря: отдельное тело, читалка покажет его в конце.
 */
function bibleBody(book: Book): string {
  const sections = bibleSections(book);
  if (sections.length === 0) return '';
  const items = sections
    .map(section => {
      const entries = section.entries
        .map(
          entry =>
            `      <p><strong>${escapeXml(entry.name)}</strong>${
              entry.text ? ` — ${escapeXml(entry.text)}` : ''
            }</p>`
        )
        .join('\n');
      return `    <section>\n      <title><p>${escapeXml(section.title)}</p></title>\n${entries}\n    </section>`;
    })
    .join('\n');
  return `  <body name="bible">\n    <title><p>Библия мира</p></title>\n${items}\n  </body>\n`;
}

/** `data:`-URI обложки → id бинарника и его данные. */
function coverBinary(coverUri: string | undefined): { id: string; mime: string; data: string } | null {
  if (!coverUri) return null;
  const match = /^data:([^;]+);base64,(.+)$/.exec(coverUri);
  if (!match) return null;
  return { id: 'cover-image', mime: match[1], data: match[2] };
}

/**
 * Собирает FB2-документ книги в виде строки XML.
 *
 * `visuals.assets` — вложения глав (иллюстрации), `visuals.coverUri` — готовая
 * обложка с вписанным текстом: читалки не умеют CSS-наложение, поэтому текст
 * впечатывается в картинку заранее (`utils/coverRender.ts`).
 */
export function buildFb2(
  book: Book,
  visuals: { assets?: ExportAssets; coverUri?: string; includeBible?: boolean } = {}
): string {
  const registry: ImageRegistry = { assets: visuals.assets, ids: new Map(), binaries: [] };
  const notes: Footnote[] = [];
  const title = escapeXml(book.title || 'Без названия');
  const genre = fb2Genre(book.genre);
  const annotation = (book.synopsis || '').trim();
  const annotationXml = annotation
    ? `      <annotation>\n${paragraphs(annotation)
        .map(paragraph => `        <p>${escapeXml(paragraph)}</p>`)
        .join('\n')}\n      </annotation>\n`
    : '';
  const date = book.createdAt ? new Date(book.createdAt).toISOString().slice(0, 10) : '';

  // Сборник — вложенные секции: рассказ, внутри его главы. Книга и рассказ
  // остаются плоским списком секций.
  const groups = exportStoryGroups(book);
  const grouped = groups.some(group => group.title);
  const body = grouped
    ? groups.map(group => storySection(group.title, group.chapters, registry, notes)).join('\n')
    : book.chapters.length
      ? book.chapters.map(chapter => chapterSection(chapter, registry, notes)).join('\n')
      : chapterSection({ title: 'Текст ещё не написан', content: '' } as Chapter, registry, notes);

  const cover = coverBinary(visuals.coverUri);
  const coverXml = cover ? `    <coverpage>\n      <image xlink:href="#${cover.id}" />\n    </coverpage>\n` : '';
  const binaries = [
    ...(cover ? [cover] : []),
    ...registry.binaries,
  ]
    .map(
      binary =>
        `  <binary id="${binary.id}" content-type="${binary.mime}">${binary.data}</binary>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink" xmlns:xlink="http://www.w3.org/1999/xlink">
  <description>
    <title-info>
      <genre>${genre}</genre>
      <author>
        <first-name></first-name>
        <last-name></last-name>
        <nickname></nickname>
      </author>
      <book-title>${title}</book-title>
${annotationXml}      <lang>ru</lang>
${date ? `      <date>${date}</date>\n` : ''}    </title-info>
    <document-info>
      <author>
        <first-name></first-name>
        <last-name></last-name>
      </author>
      <program-used>${escapeXml(BRAND.name)}</program-used>
${date ? `      <date value="${date}">${date}</date>\n` : ''}      <id>${escapeXml(book.id || 'book')}</id>
      <version>1.0</version>
    </document-info>
${coverXml}  </description>
  <body>
${body}
  </body>
${notesBody(notes)}${glossaryBody(book.terms)}${visuals.includeBible ? bibleBody(book) : ''}${binaries ? `${binaries}\n` : ''}</FictionBook>
`;
}
