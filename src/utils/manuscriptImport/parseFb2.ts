/**
 * FB2 → главы.
 *
 * FB2 — XML, но разбирается он здесь без `DOMParser`: важны только
 * `description/title-info` (название, автор, жанр, аннотация) и вложенные
 * `body/section` (заголовок + абзацы). Разметку книги не рендерим и ссылки не
 * открываем, поэтому «текстовый» разбор безопаснее и переносимее.
 *
 * Секции уходят в общую модель разметки (`markup.ts`) как текст с `#`-заголовками:
 * так FB2 получает склейку крошечных секций и нарезку длинных — раньше секция
 * без текста (титул, примечания) становилась отдельной «главой».
 *
 * Кодировка (часто `windows-1251`) снимается раньше — в `utils/textDecoding.ts`.
 */
import { BOOK_IMPORT_LIMITS } from '../bookImport/limits';
import type { ParsedChapter, ParsedManuscript } from './types';
import { warning } from './types';
import { decodeEntities, sectionsToHeadingText, collapse } from './htmlText';
import { splitChapters } from './splitChapters';
import { stripExtension } from './parsePlain';

interface Fb2ParseOptions {
  fileName: string;
  bytes: number;
}

/** Внутренний текст тега (без вложенных одноимённых тегов). */
function innerOf(xml: string, tag: string): string {
  const match = xml.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}\\s*>`, 'i'));
  return match ? match[1] : '';
}

/** Текст без тегов: сущности раскрываются, пробелы схлопываются. */
function textOf(xml: string): string {
  return collapse(decodeEntities(xml.replace(/<[^>]*>/g, ' ')));
}

/** Содержимое `<title>` секции — название главы. */
function sectionTitle(section: string): string {
  const title = innerOf(section, 'title');
  return title ? textOf(title) : '';
}

/** Содержимое секции без её собственных открывающего и закрывающего тегов. */
function sectionInner(section: string): string {
  const open = section.match(/^\s*<section\b[^>]*>/i);
  const close = section.match(/<\/section\s*>\s*$/i);
  let inner = section;
  if (open) inner = inner.slice(open[0].length);
  if (close) inner = inner.slice(0, inner.length - close[0].length);
  return inner;
}

/** Строки таблицы: ячейки через ` | `, строки — отдельными абзацами. */
function tableText(table: string): string {
  const rows = table.match(/<tr\b[^>]*>[\s\S]*?<\/tr\s*>/gi) ?? [];
  return rows
    .map(row => {
      const cells = row.match(/<t[dh]\b[^>]*>[\s\S]*?<\/t[dh]\s*>/gi) ?? [];
      return cells.map(cell => textOf(cell)).filter(Boolean).join(' | ');
    })
    .filter(Boolean)
    .join('\n');
}

/** Блоки текста секции: абзацы, стихи (`<v>`) и таблицы — в порядке документа. */
const SECTION_BLOCK_RE =
  /<p\b[^>]*>[\s\S]*?<\/p\s*>|<v\b[^>]*>[\s\S]*?<\/v\s*>|<table\b[^>]*>[\s\S]*?<\/table\s*>/gi;

/** Абзацы самой секции (вложенные секции и `<title>` читаются отдельно). */
function sectionParagraphs(section: string): string[] {
  // `<title>` — это название главы, а не текст: иначе оно дублировалось бы в
  // теле главы и при повторном разборе выглядело бы ещё одним заголовком.
  const inner = sectionInner(section).replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>/gi, ' ');
  let without = inner;
  for (const nested of topLevelSections(inner)) without = without.replace(nested, ' ');

  // Стихи и таблицы — тоже текст книги: `<p>`-выборка их молча теряла.
  const blocks = without.match(SECTION_BLOCK_RE) ?? [];
  const paragraphs = blocks
    .map(block => (/^<table/i.test(block) ? tableText(block) : textOf(block)))
    .filter(Boolean);

  // Текст вне известных блоков (например, прямая строка в секции) не выбрасываем.
  const leftover = textOf(without.replace(SECTION_BLOCK_RE, ' '));
  if (leftover) paragraphs.push(leftover);
  return paragraphs;
}

/**
 * Делит `<body>` на секции верхнего уровня, балансируя открывающие и
 * закрывающие теги: вложенные `<section>` остаются внутри родителя.
 */
function topLevelSections(body: string): string[] {
  const sections: string[] = [];
  const tokenRe = /<section\b[^>]*>|<\/section\s*>/gi;
  let depth = 0;
  let start = -1;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(body)) !== null) {
    const isOpen = match[0][1] !== '/';
    if (isOpen) {
      if (depth === 0) start = match.index;
      depth += 1;
      continue;
    }
    depth = Math.max(0, depth - 1);
    if (depth === 0 && start >= 0) {
      sections.push(body.slice(start, match.index + match[0].length));
      start = -1;
    }
  }
  return sections;
}

/** Метаданные книги из `description/title-info`. */
function readTitleInfo(xml: string): {
  title: string;
  author: string;
  genre: string;
  annotation: string;
} {
  const description = innerOf(xml, 'description');
  const titleInfo = innerOf(description, 'title-info');
  const bookTitle = textOf(innerOf(titleInfo, 'book-title'));
  const genre = textOf(innerOf(titleInfo, 'genre'));

  const authorBlock = innerOf(titleInfo, 'author');
  const authorParts = [
    textOf(innerOf(authorBlock, 'first-name')),
    textOf(innerOf(authorBlock, 'middle-name')),
    textOf(innerOf(authorBlock, 'last-name')),
  ].filter(Boolean);
  const author = authorParts.length > 0 ? authorParts.join(' ') : textOf(innerOf(authorBlock, 'nickname'));
  const annotation = textOf(innerOf(titleInfo, 'annotation'));

  return { title: bookTitle, author, genre, annotation };
}

/** Разбор FB2-файла. */
export function parseFb2(xml: string, options: Fb2ParseOptions): ParsedManuscript {
  const info = readTitleInfo(xml);
  const bookTitle = info.title || stripExtension(options.fileName);
  const body = innerOf(xml, 'body');

  if (!body.trim()) {
    return {
      format: 'fb2',
      fileName: options.fileName,
      suggestedTitle: bookTitle,
      suggestedAuthor: info.author || undefined,
      suggestedGenre: info.genre || undefined,
      chapters: [],
      markup: { paragraphs: [], marks: [] },
      warnings: [warning('empty-document', 'В FB2 не нашлось тела книги.')],
      bytes: options.bytes,
      chars: xml.length,
    };
  }

  const sections: ParsedChapter[] = [];

  /**
   * `lead` — текст родительской секции, который не дотянул до самостоятельной
   * главы: он отдаётся первой вложенной секции. Раньше такой текст молча
   * выбрасывался (порог 200 знаков), и «Часть первая» теряла вступление.
   */
  const readSection = (section: string, inheritedTitle: string, lead = ''): void => {
    const title = sectionTitle(section) || inheritedTitle;
    const nested = topLevelSections(sectionInner(section));
    const own = [lead, sectionParagraphs(section).join('\n\n')]
      .map(part => part.trim())
      .filter(Boolean)
      .join('\n\n');

    if (nested.length === 0) {
      if (own) sections.push({ title, text: own });
      return;
    }
    // Текст самой секции с вложенными: весомый — отдельная глава, крошечный —
    // начало первой вложенной (не теряется ни знак).
    if (own.length >= BOOK_IMPORT_LIMITS.minChapterChars) {
      sections.push({ title, text: own });
      for (const child of nested) readSection(child, title);
      return;
    }
    nested.forEach((child, index) => readSection(child, title, index === 0 ? own : ''));
  };

  const topLevel = topLevelSections(body);
  if (topLevel.length === 0) {
    const text = textOf(body);
    if (text) sections.push({ title: '', text });
  } else {
    // Текст `<body>` вне секций (вступление, эпиграф) раньше терялся. Отдаём его
    // первой секции как `lead`, не смешивая с названием книги.
    // Секции вырезаем до снятия `<title>`: строки `topLevel` взяты из исходного
    // body, и после замены заголовка они перестали бы совпадать.
    let bodyOutside = body;
    for (const section of topLevel) bodyOutside = bodyOutside.replace(section, ' ');
    bodyOutside = bodyOutside.replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>/gi, ' ');
    const bodyLead = textOf(bodyOutside);
    // Безымянная секция получает название книги — иначе первая глава стала бы «Глава 1».
    topLevel.forEach((section, index) =>
      readSection(section, bookTitle, index === 0 ? bodyLead : '')
    );
  }

  const { chapters, warnings, markup } = splitChapters(sectionsToHeadingText(sections), {
    format: 'fb2',
    fallbackFirstTitle: bookTitle,
  });
  if (chapters.length === 0) {
    warnings.push(warning('empty-document', 'В FB2 не нашлось текста книги.'));
  }

  return {
    format: 'fb2',
    fileName: options.fileName,
    suggestedTitle: bookTitle,
    suggestedAuthor: info.author || undefined,
    suggestedGenre: info.genre || undefined,
    chapters,
    markup,
    warnings,
    bytes: options.bytes,
    chars: chapters.reduce((sum, chapter) => sum + chapter.text.length, 0),
  };
}
