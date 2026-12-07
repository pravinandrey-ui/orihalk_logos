/**
 * Применение марок к DOM-выделению в WYSIWYG-редакторе.
 *
 * Работает поверх `document.getSelection()`: обёртка/снятие тега, префикс
 * цитаты и пара маркеров для пустой каретки. Сборка обратно в разметку — забота
 * вызывающего (`RichTextEditor` сериализует DOM после правки).
 *
 * Вложенные марки не поддерживаются осознанно: внутренняя разметка внутри
 * внешней остаётся текстом — ровно как в разборе `parseEditorMarkup`. Поэтому
 * строчная марка ставится **по блокам** (абзац остаётся абзацем, внутрь тега
 * блочный элемент не попадает), а нажатие на текст, который уже помечен,
 * снимает марку, а не вкладывает вторую.
 */
import {
  INLINE_MARKERS,
  LIST_PREFIX,
  SCENE_BREAK,
  type EditorMarkId,
  type InlineMarkId,
} from '../../../utils/editorMarkup';
import { formatFootnoteLine } from '../../../utils/footnotes';

const MARK_TAGS: Record<InlineMarkId, { tag: string; className?: string }> = {
  bold: { tag: 'strong' },
  italic: { tag: 'em' },
  underline: { tag: 'u' },
  system: { tag: 'span', className: 'system' },
};

/**
 * Ближайший элемент марки того же типа (для снятия).
 *
 * `tagName` в HTML всегда в верхнем регистре, а теги в `MARK_TAGS` — в нижнем
 * (`createElement` требует нижний). Сравнивать их напрямую нельзя: именно на
 * этом «снятие уже стоящей марки» молча не срабатывало и жирный вкладывался
 * вторым слоем.
 */
function findMarkWrapper(
  node: Node,
  root: HTMLElement,
  mark: InlineMarkId
): HTMLElement | null {
  const { tag, className } = MARK_TAGS[mark];
  const tagName = tag.toUpperCase();
  let element: Element | null = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  while (element && element !== root) {
    const sameTag = element.tagName === tagName;
    const sameClass = className ? element.classList.contains(className) : true;
    if (sameTag && sameClass) return element as HTMLElement;
    element = element.parentElement;
  }
  return null;
}

/** Разворачивание обёртки: дети встают на её место. */
function unwrap(element: HTMLElement): void {
  const parent = element.parentNode;
  if (!parent) return;
  while (element.firstChild) parent.insertBefore(element.firstChild, element);
  parent.removeChild(element);
  parent.normalize();
}

/** Обёртки этой марки, которые пересекает выделение (для снятия). */
function markWrappersIn(root: HTMLElement, range: Range, mark: InlineMarkId): HTMLElement[] {
  const { tag, className } = MARK_TAGS[mark];
  const selector = className ? `${tag.toLowerCase()}.${className}` : tag.toLowerCase();
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(wrapper =>
    range.intersectsNode(wrapper)
  );
}

/**
 * Обернуть диапазон в тег марки. Возвращает созданную обёртку.
 *
 * `extractContents` + `insertNode` — единственный способ обернуть фрагмент, не
 * потеряв узлы: `surroundContents` падает на выделении через границу тега.
 */
function wrapRange(range: Range, mark: InlineMarkId): HTMLElement | null {
  if (range.collapsed) return null;
  const doc = range.startContainer.ownerDocument ?? document;
  const { tag, className } = MARK_TAGS[mark];
  const wrapper = doc.createElement(tag);
  if (className) wrapper.className = className;
  wrapper.appendChild(range.extractContents());
  range.insertNode(wrapper);
  return wrapper;
}

/** Выделение вокруг созданных обёрток: автор видит, что именно помечено. */
function selectWrappers(wrappers: HTMLElement[]): void {
  const first = wrappers[0];
  const last = wrappers[wrappers.length - 1];
  const selection = window.getSelection();
  if (!selection || !first || !last) return;
  const range = document.createRange();
  range.setStartBefore(first);
  range.setEndAfter(last);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** Блоки верхнего уровня (цитата тоже), которые пересекает выделение. */
function inlineBlocksInRange(root: HTMLElement, range: Range): HTMLElement[] {
  return Array.from(root.children).filter(child => range.intersectsNode(child)) as HTMLElement[];
}

/** Диапазон, обрезанный по одному блоку: марка ставится внутри абзаца. */
function localRangeIn(block: HTMLElement, range: Range): Range {
  const local = block.ownerDocument.createRange();
  if (block.contains(range.startContainer)) local.setStart(range.startContainer, range.startOffset);
  else local.setStart(block, 0);
  if (block.contains(range.endContainer)) local.setEnd(range.endContainer, range.endOffset);
  else local.setEnd(block, block.childNodes.length);
  return local;
}

/**
 * Строчная марка по блокам: каждый абзац помечается отдельно.
 *
 * Выделение через несколько абзацев раньше оборачивалось целиком — в тег марки
 * попадали `div`-абзацы, и после обратной сборки они склеивались в одну строку
 * (терялись и перенос, и отступ первой строки). Здесь у каждого блока свой
 * локальный диапазон, поэтому блочные элементы внутрь тега не попадают никогда.
 */
function applyInlineMarkPerBlock(root: HTMLElement, range: Range, mark: InlineMarkId): boolean {
  const blocks = inlineBlocksInRange(root, range);
  if (blocks.length === 0) return wrapRange(range, mark) !== null;

  const created: HTMLElement[] = [];
  for (const block of blocks) {
    const local = localRangeIn(block, range);
    // Пустой или служебный блок (иллюстрация, разрыв сцены) марку не получает:
    // иначе в разметку попал бы `**` вокруг одного переноса строки.
    if (!(local.toString() ?? '').trim()) continue;
    const wrapper = wrapRange(local, mark);
    if (wrapper) created.push(wrapper);
  }
  if (created.length === 0) return false;
  selectWrappers(created);
  return true;
}

/** Пустая каретка: вставляем пару маркеров и ставим курсор между ними. */
function insertMarkerPair(range: Range, open: string, close: string): void {
  const doc = range.startContainer.ownerDocument ?? document;
  const tail = doc.createTextNode(close);
  range.insertNode(tail);
  const head = doc.createTextNode(open);
  tail.parentNode?.insertBefore(head, tail);

  const selection = window.getSelection();
  if (!selection) return;
  const next = doc.createRange();
  next.setStart(tail, 0);
  next.collapse(true);
  selection.removeAllRanges();
  selection.addRange(next);
}

/**
 * Строчная марка: обернуть выделение или снять обёртку.
 *
 * Порядок решений:
 *  1. марка уже стоит на границе выделения (или под кареткой) — снимаем её
 *     целиком: `****` и `**жир**ный**` — не разметка, а мусор;
 *  2. пустая каретка — пара маркеров с курсором внутри;
 *  3. иначе — обёртка по блокам (`applyInlineMarkPerBlock`).
 */
function applyInlineMarkToSelection(
  root: HTMLElement,
  selection: Selection,
  mark: InlineMarkId
): boolean {
  if (selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return false;

  // Частичное попадание в марку — тоже снятие: выделение может начинаться внутри
  // жирного слова и заканчиваться за ним.
  const onEdge =
    findMarkWrapper(range.startContainer, root, mark) ??
    findMarkWrapper(range.endContainer, root, mark);
  if (onEdge) {
    const wrappers = markWrappersIn(root, range, mark);
    // Обёртка, в которой стоит граница, снимается всегда — даже если каретка
    // оказалась ровно на её краю и `intersectsNode` этого не увидел.
    if (!wrappers.includes(onEdge)) wrappers.push(onEdge);
    for (const wrapper of wrappers) unwrap(wrapper);
    return true;
  }

  if (range.collapsed) {
    const { open, close } = INLINE_MARKERS[mark];
    insertMarkerPair(range, open, close);
    return true;
  }

  return applyInlineMarkPerBlock(root, range, mark);
}

/** Блоки верхнего уровня, которые пересекает выделение. */
function blocksInRange(root: HTMLElement, range: Range): HTMLElement[] {
  return Array.from(root.children).filter(
    child => range.intersectsNode(child) && (child as HTMLElement).tagName !== 'BLOCKQUOTE'
  ) as HTMLElement[];
}

/** Цитата: строки выделения становятся `blockquote` или перестают ими быть. */
function applyQuoteToSelection(root: HTMLElement, selection: Selection): boolean {
  if (selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return false;

  const blocks = blocksInRange(root, range);
  if (blocks.length === 0) {
    // Всё выделение уже внутри цитат — снимаем их.
    const quotes = Array.from(root.children).filter(
      child => child.tagName === 'BLOCKQUOTE' && range.intersectsNode(child)
    ) as HTMLElement[];
    if (quotes.length === 0) return false;
    for (const quote of quotes) unwrap(quote);
    return true;
  }

  for (const block of blocks) {
    const quote = document.createElement('blockquote');
    block.parentNode?.insertBefore(quote, block);
    quote.appendChild(block);
  }
  return true;
}

/** Первый блочный ребёнок корня, в котором стоит каретка. */
function blockOfRange(root: HTMLElement, range: Range): HTMLElement | null {
  let node: Node | null = range.startContainer;
  while (node && node.parentNode !== root) node = node.parentNode;
  return node && node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : null;
}

/**
 * Список в WYSIWYG: `• ` в начале каждого выделенного блока.
 *
 * Маркер ставится текстом, а не списком DOM: книга хранит разметку строкой, и
 * теги пришлось бы разбирать обратно в префиксы — лишний слой, на котором
 * теряются переносы. Тот же символ, что и в режиме «разметка видна».
 */
function applyListToSelection(root: HTMLElement, selection: Selection): boolean {
  if (selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return false;

  const blocks = blocksInRange(root, range);
  // Всё выделение внутри цитат: цитата — блочный уровень, список к ней не лепим.
  if (blocks.length === 0) return false;

  const allListed = blocks.every(block => (block.textContent ?? '').startsWith(LIST_PREFIX));
  for (const block of blocks) {
    const text = block.textContent ?? '';
    if (allListed) {
      const first = block.firstChild;
      if (first?.nodeType === Node.TEXT_NODE) {
        first.nodeValue = (first.nodeValue ?? '').replace(/^•\s?/, '');
        if (!(first.nodeValue ?? '').trim() && block.childNodes.length > 1) block.removeChild(first);
      }
      continue;
    }
    if (text.startsWith(LIST_PREFIX)) continue;
    block.insertBefore(block.ownerDocument.createTextNode(LIST_PREFIX), block.firstChild);
  }
  return true;
}

/** Разрыв сцены: отдельный блок `* * *` сразу после блока с кареткой. */
function applySceneBreakToSelection(root: HTMLElement, selection: Selection): boolean {
  if (selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return false;

  const doc = root.ownerDocument;
  const block = doc.createElement('div');
  block.className = 'scene-break';
  block.setAttribute('contenteditable', 'false');
  block.textContent = SCENE_BREAK;

  const anchor = blockOfRange(root, range);
  if (anchor) anchor.after(block);
  else root.appendChild(block);

  // Пустой блок после разрыва: продолжать писать нужно с новой строки.
  let next = block.nextElementSibling as HTMLElement | null;
  if (!next) {
    next = doc.createElement('div');
    next.appendChild(doc.createElement('br'));
    block.after(next);
  }
  const caret = doc.createRange();
  caret.setStart(next, 0);
  caret.collapse(true);
  selection.removeAllRanges();
  selection.addRange(caret);
  return true;
}

/**
 * Сноска в WYSIWYG: метка `[^N]` в тексте и строка `[^N]: текст` в конце главы.
 *
 * Выделение не теряется: если оно было, фрагмент **уезжает** в сноску, а в
 * тексте остаётся метка — ровно как в режиме «разметка видна».
 */
function applyFootnoteToSelection(root: HTMLElement, selection: Selection): boolean {
  if (selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return false;

  const doc = root.ownerDocument;
  const numbers = [...(root.textContent ?? '').matchAll(/\[\^(\d+)\]/g)].map(match =>
    Number(match[1])
  );
  const number = (numbers.length ? Math.max(...numbers) : 0) + 1;
  const selected = range.collapsed ? '' : (range.extractContents().textContent ?? '');

  const note = doc.createElement('sup');
  note.className = 'footnote-ref';
  note.textContent = `[^${number}]`;
  range.insertNode(note);

  const line = doc.createElement('div');
  line.className = 'footnote-line';
  line.setAttribute('contenteditable', 'false');
  line.textContent = formatFootnoteLine(number, selected);
  root.appendChild(line);

  // Каретка — на текст сноски: автор сразу печатает пояснение. Если пояснение
  // пришло из выделения, выделяем его, чтобы было видно, что именно уехало.
  const target = line.firstChild;
  if (target) {
    const caret = doc.createRange();
    const prefixLength = `[^${number}]: `.length;
    caret.setStart(target, Math.min(prefixLength, (target.nodeValue ?? '').length));
    caret.setEnd(target, (target.nodeValue ?? '').length);
    selection.removeAllRanges();
    selection.addRange(caret);
  }
  return true;
}

/** Единая точка: марка по id, с учётом того, что часть марок — блочная. */
export function applyMarkToDomSelection(
  root: HTMLElement,
  selection: Selection,
  mark: EditorMarkId
): boolean {
  if (mark === 'quote') return applyQuoteToSelection(root, selection);
  if (mark === 'list') return applyListToSelection(root, selection);
  if (mark === 'scene') return applySceneBreakToSelection(root, selection);
  if (mark === 'footnote') return applyFootnoteToSelection(root, selection);
  return applyInlineMarkToSelection(root, selection, mark);
}
