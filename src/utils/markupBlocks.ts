/**
 * Один язык разметки для всех выгрузок: блоки главы и строчные фрагменты.
 *
 * Пока HTML собирал `<p>`/`<blockquote>` по строкам, а FB2 и EPUB экранировали
 * текст целиком, `**жирный**`, `• список` и `[^1]` уезжали в читалку сырыми.
 * Чинить это в каждом формате отдельно — значит завести три разных понимания
 * одной разметки. Поэтому разбор живёт здесь, а форматы только отображают
 * блоки в свои теги:
 *
 * | Блок        | HTML             | FB2                    | EPUB (XHTML)             |
 * |-------------|------------------|------------------------|--------------------------|
 * | paragraph   | `<p>`            | `<p>`                  | `<p>`                    |
 * | system      | `p.system`       | `<subtitle>`/`p`       | `p.system`               |
 * | quote       | `<blockquote>`   | `<cite>`               | `<blockquote>`           |
 * | list        | `<ul><li>`       | `<p>• …</p>`           | `<ul><li>`               |
 * | scene       | `<hr>`           | `<empty-line/>` + знак | `<hr class="scene-break">` |
 * | image       | `<figure>`       | `<image>`              | `<figure>`               |
 *
 * Сноски — не блок: метки живут в строчных фрагментах (`footnote`), а тексты
 * определений возвращаются рядом с блоками. Перенумерация — здесь же: читатель
 * не должен видеть «1, 3», если вторую сноску удалили, а книга при этом не
 * переписывается — считаем по локальной копии текста.
 */
import {
  findInlineClose,
  isListLine,
  isQuoteLine,
  isSceneBreakLine,
  LIST_PREFIX,
  QUOTE_PREFIX,
} from './editorMarkupCore';
import { parseImageMarker, type ImageMarker } from './editorMarkupImages';
import { parseFootnotes, renumberFootnotes, type Footnote } from './footnotes';

/** Строчная марка, оборачивающая фрагмент текста. */
type InlineStyle = 'bold' | 'italic' | 'underline' | 'system';

export type InlineRun =
  | { kind: 'text'; text: string; styles: InlineStyle[] }
  | { kind: 'footnote'; number: number };

export type MarkupBlock =
  | { kind: 'paragraph'; lines: InlineRun[][] }
  | { kind: 'quote'; lines: InlineRun[][] }
  | { kind: 'list'; items: InlineRun[][] }
  | { kind: 'scene' }
  | { kind: 'system'; runs: InlineRun[] }
  | { kind: 'image'; marker: ImageMarker };

interface ParsedMarkup {
  blocks: MarkupBlock[];
  /** Тексты сносок в порядке следования определений (номера — после перенумерации). */
  footnotes: Footnote[];
}

/**
 * Порядок открывающих маркеров: `**` раньше `*`, `__` раньше одиночных.
 * Тот же реестр, что у панели форматирования (`editorMarkupCore.INLINE_ORDER`).
 */
const OPENERS: Array<{ id: InlineStyle; open: string; close: string }> = [
  { id: 'bold', open: '**', close: '**' },
  { id: 'underline', open: '__', close: '__' },
  { id: 'system', open: '[[', close: ']]' },
  { id: 'italic', open: '*', close: '*' },
];

/** Предел вложенности: разметка авторская, глубже трёх уровней её не бывает. */
const MAX_DEPTH = 6;

const FOOTNOTE_REF = /\[\^(\d+)\]/g;

/** Текст с метками сносок → текстовые фрагменты и метки по порядку. */
function pushText(runs: InlineRun[], text: string, styles: InlineStyle[]): void {
  if (!text) return;
  let last = 0;
  for (const match of text.matchAll(FOOTNOTE_REF)) {
    const at = match.index ?? 0;
    if (at > last) runs.push({ kind: 'text', text: text.slice(last, at), styles: [...styles] });
    runs.push({ kind: 'footnote', number: Number(match[1]) });
    last = at + match[0].length;
  }
  if (last < text.length) {
    runs.push({ kind: 'text', text: text.slice(last), styles: [...styles] });
  }
}

/**
 * Строчная разметка → фрагменты с марками.
 *
 * Разбор рекурсивный, а не цепочкой регулярок: `**жирный *курсив* **` должен
 * давать вложенные марки, а не съеденную звёздочку. Незакрытый маркер остаётся
 * текстом — автор видит ровно то, что напечатал.
 */
export function parseInlineRuns(
  text: string,
  styles: InlineStyle[] = [],
  depth = 0
): InlineRun[] {
  const runs: InlineRun[] = [];
  if (!text) return runs;
  if (depth > MAX_DEPTH) {
    pushText(runs, text, styles);
    return runs;
  }

  let buffer = '';
  let index = 0;
  while (index < text.length) {
    const opener = OPENERS.find(mark => text.startsWith(mark.open, index));
    if (!opener) {
      buffer += text[index];
      index += 1;
      continue;
    }
    const contentFrom = index + opener.open.length;
    const closeAt =
      opener.id === 'italic'
        ? findInlineClose(text, contentFrom, '*')
        : text.indexOf(opener.close, contentFrom);
    if (closeAt < 0 || closeAt === contentFrom) {
      // Незакрытая марка — обычный текст, а не потерянный фрагмент.
      buffer += opener.open;
      index = contentFrom;
      continue;
    }
    pushText(runs, buffer, styles);
    buffer = '';
    runs.push(
      ...parseInlineRuns(text.slice(contentFrom, closeAt), [...styles, opener.id], depth + 1)
    );
    index = closeAt + opener.close.length;
  }

  pushText(runs, buffer, styles);
  return runs;
}

/** Строка без префикса блока — для разбора её содержимого. */
function stripPrefix(line: string, prefix: string): string {
  return line.trimStart().startsWith(prefix) ? line.trimStart().slice(prefix.length) : line;
}

/**
 * Разбор главы на блоки.
 *
 * `renumber` (по умолчанию `true`) — перенумерация сносок по порядку первого
 * упоминания на **локальной копии** текста: книга не переписывается, но читалка
 * не видит дыр в нумерации.
 */
export function parseMarkupBlocks(
  text: string | null | undefined,
  options: { renumber?: boolean } = {}
): ParsedMarkup {
  const blocks: MarkupBlock[] = [];
  if (!text) return { blocks, footnotes: [] };

  const source = options.renumber === false ? text : renumberFootnotes(text);
  const parsed = parseFootnotes(source);

  let paragraph: InlineRun[][] = [];
  let quote: InlineRun[][] = [];
  let list: InlineRun[][] = [];

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push({ kind: 'paragraph', lines: paragraph });
    paragraph = [];
  };
  const flushQuote = () => {
    if (quote.length === 0) return;
    blocks.push({ kind: 'quote', lines: quote });
    quote = [];
  };
  const flushList = () => {
    if (list.length === 0) return;
    blocks.push({ kind: 'list', items: list });
    list = [];
  };
  const flushAll = () => {
    flushParagraph();
    flushQuote();
    flushList();
  };

  // Определения сносок из тела уже вынуты `parseFootnotes`: в тексте остаются
  // только метки, а сами пояснения форматы печатают в конце главы или книги.
  for (const line of parsed.body.split('\n')) {
    const image = parseImageMarker(line);
    if (image) {
      flushAll();
      blocks.push({ kind: 'image', marker: image });
      continue;
    }
    if (isSceneBreakLine(line)) {
      flushAll();
      blocks.push({ kind: 'scene' });
      continue;
    }
    if (isQuoteLine(line)) {
      flushParagraph();
      flushList();
      quote.push(parseInlineRuns(stripPrefix(line, QUOTE_PREFIX)));
      continue;
    }
    if (isListLine(line)) {
      flushParagraph();
      flushQuote();
      list.push(parseInlineRuns(stripPrefix(line.trimStart(), LIST_PREFIX)));
      continue;
    }
    flushQuote();
    flushList();
    if (!line.trim()) {
      flushParagraph();
      continue;
    }
    const system = /^\[\[([\s\S]+)\]\]$/.exec(line.trim());
    if (system) {
      flushParagraph();
      blocks.push({ kind: 'system', runs: parseInlineRuns(system[1]) });
      continue;
    }
    paragraph.push(parseInlineRuns(line));
  }
  flushAll();

  return { blocks, footnotes: parsed.footnotes };
}

/** Чистый текст фрагментов — для плоских форматов (TXT, подписи, alt). */
export function runsToPlainText(runs: InlineRun[]): string {
  return runs
    .map(run => (run.kind === 'footnote' ? `[${run.number}]` : run.text))
    .join('');
}
