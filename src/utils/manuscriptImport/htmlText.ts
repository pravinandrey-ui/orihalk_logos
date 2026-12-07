/**
 * HTML/XHTML → текстовые секции. Без `DOMParser` и без `innerHTML`.
 *
 * Почему свой разбор, а не `DOMParser`: (1) скрипты не исполняются и ресурсы не
 * тянутся в любом случае — мы вообще не создаём документ; (2) модуль остаётся
 * чистым и тестируется в node-окружении; (3) `<…>` в тексте книги никогда не
 * становится разметкой.
 *
 * Маркеры заголовков — управляющие символы `\u0001`/`\u0002`: в тексте книги их
 * не бывает, поэтому склейка секций не путается с содержимым.
 */
import type { ParsedChapter } from './types';

const HEADING_MARK_START = '\u0001';
const HEADING_MARK_END = '\u0002';

/** Таблица HTML-сущностей, которая реально встречается в книгах. */
const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  laquo: '«',
  raquo: '»',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  copy: '©',
  reg: '®',
  deg: '°',
  middot: '·',
  bull: '•',
};

/** Раскрывает именованные и числовые сущности; неизвестные оставляет как есть. */
export function decodeEntities(text: string): string {
  // Числовые сущности — строго по своей системе счисления: иначе `&#123abc;`
  // разбирался бы как 123 и молча превращался в чужой символ.
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const isHex = body[1] === 'x' || body[1] === 'X';
      const code = Number.parseInt(isHex ? body.slice(2) : body.slice(1), isHex ? 16 : 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return whole;
      try {
        return String.fromCodePoint(code);
      } catch {
        return whole;
      }
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** Убирает блоки, содержимое которых текстом книги не является. */
function stripNoise(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|head|noscript|svg|iframe|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(script|style|head|noscript|svg|iframe|template)\b[^>]*\/>/gi, ' ');
}

/** Заменяет заголовки маркерами: дальше режет `splitHtmlSections`. */
function markHeadings(html: string): string {
  return html.replace(
    /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi,
    (_whole, _level: string, inner: string) =>
      `\n\n${HEADING_MARK_START}${inner.replace(/<[^>]*>/g, ' ')}${HEADING_MARK_END}\n\n`
  );
}

/** Переводы строк от блочных тегов — иначе абзацы слипаются в одну строку. */
function markBlocks(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|li|ul|ol|blockquote|pre|tr|td|th|figcaption|dd|dt)\s*>/gi, '\n\n')
    .replace(/<(p|div|section|article|li|ul|ol|blockquote|pre|tr|figcaption)\b[^>]*>/gi, '\n\n');
}

/** Текст без разметки: теги вырезаны, сущности раскрыты, пробелы схлопнуты. */
export function htmlToText(html: string): string {
  const stripped = markBlocks(markHeadings(stripNoise(html))).replace(/<[^>]*>/g, ' ');
  return collapse(decodeEntities(stripped));
}

/** Схлопывание пробелов с сохранением абзацев. */
export function collapse(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Разбирает HTML/XHTML-документ на секции по `h1..h3`.
 *
 * Секция — это заголовок **вместе со следующим за ним текстом** до очередного
 * заголовка. Разделять их нельзя: пока «заголовок» и «безымянный текст» шли
 * отдельными секциями, `parseHtml` не находил ни одной секции с названием и
 * текстом, а EPUB терял названия глав (`filter(section => section.text)`).
 *
 * Секция без заголовка (текст до первого заголовка) возвращается с пустым
 * `title`: вызывающий код решает, приклеить её к следующей главе или превратить
 * в главу с названием из `<title>`/имени файла.
 */
export function splitHtmlSections(html: string): ParsedChapter[] {
  const normalized = markBlocks(markHeadings(stripNoise(html)));
  // Заголовки превращены в маркеры — теперь режем по ним, а теги снимаем позже.
  const markerRe = new RegExp(`${HEADING_MARK_START}([\\s\\S]*?)${HEADING_MARK_END}`, 'g');
  const parts: Array<{ title: string; body: string }> = [];

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = markerRe.exec(normalized)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ title: '', body: normalized.slice(lastIndex, match.index) });
    }
    parts.push({ title: decodeEntities(match[1]).replace(/\s+/g, ' ').trim(), body: '' });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < normalized.length) {
    parts.push({ title: '', body: normalized.slice(lastIndex) });
  }

  // Текст после заголовка принадлежит ему; текст до первого заголовка остаётся
  // безымянной секцией — что с ним делать, решает вызывающий код.
  const merged: Array<{ title: string; body: string }> = [];
  for (const part of parts) {
    const previous = merged[merged.length - 1];
    if (!part.title && previous?.title) {
      previous.body += part.body;
      continue;
    }
    merged.push({ ...part });
  }

  const sections: ParsedChapter[] = [];
  for (const part of merged) {
    const text = collapse(decodeEntities(part.body.replace(/<[^>]*>/g, ' ')));
    if (!part.title && !text) continue;
    if (!part.title) {
      // Текст до первого заголовка — отдельная секция «без названия».
      sections.push({ title: '', text });
      continue;
    }
    sections.push({ title: part.title, text });
  }
  return sections;
}

/** `<title>` HTML-документа (для подсказки названия книги). */
export function readHtmlTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title\s*>/i);
  return match ? collapse(decodeEntities(match[1].replace(/<[^>]*>/g, ' '))) : '';
}

/**
 * Сочетает текст и заголовки в одну строку с явными заголовками глав — формат,
 * который понимает `splitChapters`. Нужен там, где разметку проще превратить в
 * текст с маркерами, чем резать секции вручную (EPUB-документы).
 */
export function sectionsToHeadingText(sections: ParsedChapter[]): string {
  return sections
    .map(section => (section.title ? `# ${section.title}\n\n${section.text}` : section.text))
    .filter(Boolean)
    .join('\n\n');
}
