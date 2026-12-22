/**
 * Мост между авторской разметкой (`utils/editorMarkup.ts`) и DOM редактора.
 *
 * Книга хранится **авторской разметкой** (`*курсив*`, `**выделение**`,
 * `__подчёркивание__`, `> цитата`, `[[система]]`). WYSIWYG меняет только слой
 * показа: `editorMarkupToFragment` строит из разметки настоящие `<em>/<strong>/`,
 * а `domToEditorMarkup` собирает DOM обратно в ту же строку. Поэтому счётчики
 * объёма, экспорт и диффы версий не меняются.
 *
 * Модель DOM намеренно простая — **строка = блочный элемент** (`div`), цитата =
 * `blockquote`. Такая структура переживает Enter в contenteditable и не требует
 * пересборки дерева на каждом нажатии (пересборка ломает каретку).
 */
import {
  IMAGE_LOST_NOTE,
  INLINE_MARKERS,
  QUOTE_PREFIX,
  SCENE_BREAK,
  formatImageMarker,
  isDialogueLine,
  isQuoteLine,
  isSceneBreakLine,
  parseEditorMarkup,
  parseImageMarker,
  type ImageMarker,
  type InlineMarkId,
  type EditorSegment,
} from './editorMarkup';
import { parseFootnoteLine, parseFootnotes } from './footnotes';

/** Строчные марки → тег DOM. */
const MARK_TAGS: Record<InlineMarkId, { tag: string; className?: string }> = {
  bold: { tag: 'strong' },
  italic: { tag: 'em' },
  underline: { tag: 'u' },
  system: { tag: 'span', className: 'system' },
};

const BLOCK_TAGS = new Set([
  'DIV',
  'P',
  'BLOCKQUOTE',
  'PRE',
  'LI',
  'UL',
  'OL',
  'SECTION',
  'ARTICLE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
]);

function isBlockElement(element: Element): boolean {
  return BLOCK_TAGS.has(element.tagName);
}

/** Внутренний текст марки: `**жирный**` → `жирный`. */
function markInnerText(segment: EditorSegment, mark: InlineMarkId): string {
  const { open, close } = INLINE_MARKERS[mark];
  if (segment.text.startsWith(open) && segment.text.endsWith(close)) {
    return segment.text.slice(open.length, segment.text.length - close.length);
  }
  return segment.text;
}

/** Строчные узлы для одной строки разметки (рекурсивно — вложенные марки тоже). */
function inlineNodesFromText(
  doc: Document,
  text: string,
  footnotes?: Map<number, string>
): Node[] {
  const nodes: Node[] = [];
  for (const segment of parseEditorMarkup(text)) {
    if (segment.type === 'text') {
      if (segment.text) nodes.push(doc.createTextNode(segment.text));
      continue;
    }
    if (segment.type === 'quote' || segment.type === 'image' || segment.type === 'list') {
      // Цитата, иллюстрация и маркер списка — блочный уровень; внутри строки
      // такого сегмента быть не может (разбираются отдельно).
      nodes.push(doc.createTextNode(segment.text));
      continue;
    }
    if (segment.type === 'scene') {
      nodes.push(doc.createTextNode(segment.text));
      continue;
    }
    if (segment.type === 'footnote') {
      // В WYSIWYG — как в Word: надстрочный номер. Исходный `[^1]` хранится в
      // `data-footnote`, и обратная сборка возвращает его в разметку.
      const number = Number(segment.text.replace(/[^\d]/g, '')) || 1;
      const sup = doc.createElement('sup');
      sup.className = 'footnote-ref';
      sup.setAttribute('data-footnote', String(number));
      sup.title = footnotes?.get(number) || `Сноска ${number}`;
      sup.textContent = String(number);
      nodes.push(sup);
      continue;
    }
    const mark = segment.type;
    const { tag, className } = MARK_TAGS[mark];
    const element = doc.createElement(tag);
    if (className) element.className = className;
    for (const child of inlineNodesFromText(doc, markInnerText(segment, mark), footnotes)) {
      element.appendChild(child);
    }
    nodes.push(element);
  }
  return nodes;
}

/** Чем рисовать иллюстрации в WYSIWYG: id вложения → `data:`-URI. */
interface FragmentOptions {
  resolveImage?: (assetId: string) => string | undefined;
}

/**
 * `figure` иллюстрации для WYSIWYG: картинка не редактируется
 * (`contenteditable="false"`), подпись — обычный текст снизу. `data-asset-id`
 * переживает сериализацию: именно из него `domToEditorMarkup` собирает маркер.
 */
export function createImageFigure(
  doc: Document,
  marker: ImageMarker,
  options?: FragmentOptions
): HTMLElement {
  const figure = doc.createElement('figure');
  figure.className = 'chapter-figure';
  figure.setAttribute('contenteditable', 'false');
  figure.setAttribute('data-asset-id', marker.assetId);

  const src = options?.resolveImage?.(marker.assetId);
  if (src) {
    const image = doc.createElement('img');
    image.setAttribute('src', src);
    image.setAttribute('alt', marker.caption);
    image.setAttribute('loading', 'lazy');
    figure.appendChild(image);
  } else {
    // Файла нет: честная пометка вместо пустого места. Маркер и подпись
    // остаются, поэтому потерянная иллюстрация не исчезает из книги молча.
    const lost = doc.createElement('div');
    lost.className = 'chapter-figure__lost';
    lost.textContent = IMAGE_LOST_NOTE;
    figure.appendChild(lost);
  }

  if (marker.caption) {
    const caption = doc.createElement('figcaption');
    caption.textContent = marker.caption;
    figure.appendChild(caption);
  }
  return figure;
}

/**
 * Разметка → `DocumentFragment` для `contenteditable`.
 *
 * Пустая строка становится пустым блоком (`<div><br></div>`) — иначе браузер не
 * даст поставить туда каретку и «проглотит» абзацный разрыв.
 */
export function editorMarkupToFragment(
  text: string,
  doc: Document = document,
  options?: FragmentOptions
): DocumentFragment {
  const fragment = doc.createDocumentFragment();
  const lines = (text || '').split('\n');
  const footnotes = new Map(parseFootnotes(text || '').footnotes.map(note => [note.number, note.text]));

  for (const line of lines) {
    const marker = parseImageMarker(line);
    if (marker) {
      fragment.appendChild(createImageFigure(doc, marker, options));
      continue;
    }
    if (isQuoteLine(line)) {
      const quote = doc.createElement('blockquote');
      for (const child of inlineNodesFromText(doc, line.replace(/^>\s?/, ''), footnotes)) {
        quote.appendChild(child);
      }
      if (!quote.firstChild) quote.appendChild(doc.createElement('br'));
      fragment.appendChild(quote);
      continue;
    }
    // Разрыв сцены: отдельный нередактируемый блок с текстом `* * *`. Маркер
    // остаётся текстом, поэтому обратная сборка возвращает ровно его, а
    // читатель видит знак по центру (стиль — `.scene-break`).
    if (isSceneBreakLine(line)) {
      const scene = doc.createElement('div');
      scene.className = 'scene-break';
      scene.setAttribute('contenteditable', 'false');
      scene.textContent = SCENE_BREAK;
      fragment.appendChild(scene);
      continue;
    }
    // Строка-определение сноски: показ только для чтения. Полноценное
    // редактирование в contentEditable — источник тихих потерь текста, поэтому
    // правят сноски в режиме «разметка видна», а здесь видно их текст.
    if (parseFootnoteLine(line) !== null) {
      // Определение живёт в DOM скрытым: так оно переживает обратную сборку
      // разметки, но автор видит сноску в панели справа/снизу, как в Word.
      const note = doc.createElement('div');
      note.className = 'footnote-line hidden';
      note.setAttribute('contenteditable', 'false');
      note.textContent = line.trim();
      fragment.appendChild(note);
      continue;
    }

    const block = doc.createElement('div');
    for (const child of inlineNodesFromText(doc, line, footnotes)) block.appendChild(child);
    if (!block.firstChild) block.appendChild(doc.createElement('br'));
    fragment.appendChild(block);
  }

  return fragment;
}

/** Строчная часть элемента в разметку: `<em>a</em>b` → `*a*b`. */
function serializeInline(node: Node): string {
  let out = '';
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      out += (child.nodeValue ?? '').replace(/\u00a0/g, ' ');
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const element = child as HTMLElement;
    if (element.tagName === 'BR') {
      out += '\n';
      continue;
    }
    const inner = serializeInline(element);
    switch (element.tagName) {
      case 'SUP':
        if (element.classList.contains('footnote-ref')) {
          const number = element.getAttribute('data-footnote') ?? (inner.match(/\d+/) ?? ['1'])[0];
          out += `[^${number}]`;
          break;
        }
        out += inner;
        break;
      case 'STRONG':
      case 'B':
        out += `${INLINE_MARKERS.bold.open}${inner}${INLINE_MARKERS.bold.close}`;
        break;
      case 'EM':
      case 'I':
        out += `${INLINE_MARKERS.italic.open}${inner}${INLINE_MARKERS.italic.close}`;
        break;
      case 'U':
        out += `${INLINE_MARKERS.underline.open}${inner}${INLINE_MARKERS.underline.close}`;
        break;
      case 'SPAN':
        out += element.classList.contains('system')
          ? `${INLINE_MARKERS.system.open}${inner}${INLINE_MARKERS.system.close}`
          : inner;
        break;
      default:
        // Чужой блочный ребёнок внутри строки (вставка из чужого документа,
        // старый документ) — перенос строки: иначе два абзаца склеились бы в
        // один при обратной сборке разметки.
        out += isBlockElement(element) && out && !out.endsWith('\n') ? `\n${inner}` : inner;
    }
  }
  return out;
}

/**
 * Пустые строки пустого блока: по одной на каждый `<br>`, минимум одна.
 *
 * Инвариант моста — **один пустой блок = одна пустая строка**. `serializeInline`
 * отдаёт для `<div><br></div>` строку `'\n'`, и `split('\n')` превращал её в
 * `['', '']`: пересборка дерева удваивала пустые строки на каждом круге.
 */
function emptyBlockLines(element: Element): string[] {
  const breaks = element.querySelectorAll('br').length;
  return new Array<string>(Math.max(1, breaks)).fill('');
}

/** Строки строкового уровня: блочные дети дают по строке каждый. */
function collectLines(node: Node, out: string[]): void {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const value = (child.nodeValue ?? '').replace(/\u00a0/g, ' ');
      if (value) out.push(...value.split('\n'));
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const element = child as HTMLElement;
    if (element.tagName === 'BR') {
      out.push('');
      continue;
    }
    if (element.tagName === 'FIGURE') {
      // Иллюстрация: `<figure data-asset-id>` обратно в маркер. Подпись читается
      // отдельно, иначе `textContent` фигуры смешал бы её с пометкой о потере.
      const assetId = element.getAttribute('data-asset-id') ?? '';
      if (assetId) {
        const caption = (element.querySelector('figcaption')?.textContent ?? '').trim();
        out.push(formatImageMarker(assetId, caption));
      }
      continue;
    }
    if (element.tagName === 'BLOCKQUOTE') {
      // Цитата — строка с префиксом; внутренние `<br>` остаются переносами.
      const inline = serializeInline(element);
      if (!inline.trim()) {
        out.push(...emptyBlockLines(element));
        continue;
      }
      for (const line of inline.split('\n')) {
        // Пустая строка остаётся пустой: висящий `>` — ошибка разметки.
        out.push(line.trim() ? `${QUOTE_PREFIX}${line}` : '');
      }
      continue;
    }
    if (isBlockElement(element)) {
      const inline = serializeInline(element);
      if (!inline.trim()) {
        // Пустой блок — ровно одна пустая строка (см. `emptyBlockLines`).
        out.push(...emptyBlockLines(element));
        continue;
      }
      out.push(...inline.split('\n'));
      continue;
    }
    out.push(serializeInline(element));
  }
}

/**
 * DOM → разметка. Канонические переносы: строка = `\n`, абзац = пустая строка
 * (`\n\n`). Пустой блок (`<div><br></div>`) даёт **одну** пустую строку — сколько
 * в нём `<br>`, столько пустых строк, минимум одна: круговой обход
 * идемпотентен, текст не растёт. Функция чистная относительно DOM: ничего не
 * меняет в дереве.
 */
export function domToEditorMarkup(root: Node): string {
  const lines: string[] = [];
  collectLines(root, lines);
  // Хвостовые пустые блоки — это «поле после последней строки», а не текст.
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
}

/** Снимает чужие атрибуты и обёртки, оставляя только наши марки. */
function cleanElement(element: HTMLElement): void {
  for (const attr of Array.from(element.attributes)) {
    const keepClass = element.tagName === 'SPAN' && attr.name === 'class';
    // `data-asset-id` — адрес иллюстрации: без него маркер восстановить нечем.
    const keepAsset = element.tagName === 'FIGURE' && attr.name === 'data-asset-id';
    if (!keepClass && !keepAsset) element.removeAttribute(attr.name);
  }
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE) cleanElement(child as HTMLElement);
  }
}

/**
 * Разметка реплик диалога для литературного отступа (`data-dialogue`).
 *
 * Абзацы книги получают `text-indent` через CSS (`.prose-indent > div`), но
 * реплики и цитаты в книжной вёрстке идут без отступа. Признак реплики —
 * предикат `isDialogueLine` из `utils/editorMarkup.ts`; здесь только проход по
 * блочным детям корня. Атрибут не попадает в разметку (`serializeInline` читает
 * только теги и текст) и каретку не двигает. `normalizeDom` его снимает при
 * вставке — восстановит следующий проход.
 */
export function markDialogueBlocks(root: HTMLElement): void {
  for (const child of Array.from(root.children)) {
    if (!isBlockElement(child)) continue;
    const text = (child.textContent ?? '').replace(/\u00a0/g, ' ');
    if (isDialogueLine(text)) child.setAttribute('data-dialogue', '');
    else child.removeAttribute('data-dialogue');
  }
}

/**
 * Позиция N-го вхождения строки в текст редактора.
 *
 * Нужна панели поиска в WYSIWYG: подсветить совпадение там можно только
 * выделением. Вставлять в DOM служебные `<mark>` нельзя — они попали бы в
 * обратную сборку разметки и в книгу. Поэтому ищем по текстовым узлам и отдаём
 * узел и смещение в нём, а выделение ставит вызывающий.
 *
 * Совпадение, разорванное строчным тегом (`сло**во**`), не находится — это
 * осознанно: честный промах лучше подсветки не того места.
 */
export function findTextPosition(
  root: Node,
  probe: string,
  occurrence = 0,
  caseSensitive = true
): { node: Text; offset: number } | null {
  if (!probe) return null;
  const walker = (root.ownerDocument ?? document).createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const needle = caseSensitive ? probe : probe.toLowerCase();
  let seen = 0;
  let node = walker.nextNode() as Text | null;
  while (node) {
    // Приведение регистра меняет длину строки редко, но в общем случае это
    // другой массив символов: смещение считаем по исходному узлу.
    const haystack = caseSensitive ? node.data : node.data.toLowerCase();
    let from = 0;
    let index = haystack.indexOf(needle, from);
    while (index >= 0) {
      if (seen === occurrence) return { node, offset: index };
      seen += 1;
      from = index + needle.length;
      index = haystack.indexOf(needle, from);
    }
    node = walker.nextNode() as Text | null;
  }
  return null;
}

/**
 * Нормализация вставленного содержимого: `&nbsp;` → пробел, чужие стили и
 * ссылки прочь. Вызывается после вставки как обычный текст — на всякий случай,
 * если браузер всё же принёс свою обёртку.
 */
export function normalizeDom(root: HTMLElement): void {
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.nodeValue ?? '';
        if (text.includes('\u00a0')) child.nodeValue = text.replace(/\u00a0/g, ' ');
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) {
        child.parentNode?.removeChild(child);
        continue;
      }
      const element = child as HTMLElement;
      // Служебные вставки браузера (метки переноса из Word/Google Docs) — мусор.
      if (element.tagName === 'META' || element.tagName === 'STYLE' || element.tagName === 'SCRIPT') {
        element.remove();
        continue;
      }
      // Иллюстрация — системный блок: внутрь не заходим, иначе чистка вставки
      // снимала бы `src` картинки и адрес вложения.
      if (element.tagName === 'FIGURE') continue;
      cleanElement(element);
      walk(element);
    }
  };
  walk(root);
}
