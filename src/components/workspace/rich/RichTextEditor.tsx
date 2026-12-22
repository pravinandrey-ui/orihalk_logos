import React, { useCallback, useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import type { EditorMarkId } from '../../../utils/editorMarkup';
import type { TextSelection } from '../../../utils/chapterScenes';
import {
  createImageFigure,
  domToEditorMarkup,
  editorMarkupToFragment,
  findTextPosition,
  markDialogueBlocks,
  normalizeDom,
} from '../../../utils/editorDom';
import { applyMarkToDomSelection } from './useRichMarks';
import { RICH_TEXT_CLASS, resolveMarkShortcut, textAlignClass } from './richTextUtils';

interface CaretOffsets {
  start: number;
  end: number;
}

/** Позиция каретки/выделения в текстовом содержимом корня. */
function captureCaret(root: HTMLElement): CaretOffsets | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const startRange = document.createRange();
  startRange.selectNodeContents(root);
  startRange.setEnd(range.startContainer, range.startOffset);
  const endRange = document.createRange();
  endRange.selectNodeContents(root);
  endRange.setEnd(range.endContainer, range.endOffset);
  return { start: startRange.toString().length, end: endRange.toString().length };
}

/**
 * Вернуть каретку после `replaceChildren`: дерево пересобрано из той же
 * разметки, поэтому текстовые смещения те же. Без этого догрузка вложений
 * прыгала в начало главы и автор терял место правки.
 */
function restoreCaret(root: HTMLElement, offsets: CaretOffsets | null): void {
  if (!offsets) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let position = 0;
  let startNode: Text | null = null;
  let endNode: Text | null = null;
  let startOffset = 0;
  let endOffset = 0;
  let node = walker.nextNode();
  while (node) {
    const text = node as Text;
    const next = position + text.data.length;
    if (!startNode && offsets.start <= next) {
      startNode = text;
      startOffset = Math.max(0, offsets.start - position);
    }
    if (!endNode && offsets.end <= next) {
      endNode = text;
      endOffset = Math.max(0, offsets.end - position);
    }
    position = next;
    node = walker.nextNode();
  }
  if (!startNode || !endNode) return;
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.setStart(startNode, Math.min(startOffset, startNode.data.length));
  range.setEnd(endNode, Math.min(endOffset, endNode.data.length));
  selection.removeAllRanges();
  selection.addRange(range);
}

/**
 * Вставка как обычный текст: маркеры внутри сохраняются, чужие шрифты и ссылки
 * не приезжают. Строки вставляются абзацами, чтобы модель «строка = блок»
 * осталась целой.
 */
function insertPlainText(text: string): void {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  lines.forEach((line, index) => {
    if (index > 0) {
      try {
        document.execCommand('insertParagraph');
      } catch {
        document.execCommand('insertText', false, '\n');
      }
    }
    if (line) document.execCommand('insertText', false, line);
  });
}

interface RichTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  /**
   * Мост к панели форматирования: `ChapterEditor` рендерит рейл отдельно
   * (он закреплён рядом с названием главы), а марку применяет редактор.
   */
  apiRef?: React.MutableRefObject<RichEditorApi | null>;
  /**
   * Хост прокрутки текста — тот же узел, что и `contentEditable`. Нужен
   * внешнему `ScrollIndicator`: родная полоса скрыта, её роль играет тонкий
   * индикатор в отступе панели.
   */
  scrollRef?: (element: HTMLElement | null) => void;
  /**
   * Первый блок внутри области прокрутки (телефон: название главы). Название
   * уезжает наверх вместе с текстом, а не занимает строку постоянно.
   */
  leading?: React.ReactNode;
  /**
   * Расти по тексту вместо собственной прокрутки: скроллит обёртка, поэтому
   * `leading` скроллится вместе с текстом.
   */
  grow?: boolean;
  /** Выравнивание прозы: слева или по ширине. */
  textAlign?: 'left' | 'justify';
  /**
   * Резолвер картинки: id вложения → `data:`-URI. Без него иллюстрация
   * показывается честной пометкой «файл не найден», а не пустым блоком.
   */
  resolveImage?: (assetId: string) => string | undefined;
  /**
   * Счётчик поднятых вложений: когда картинки дочитались из хранилища, дерево
   * нужно пересобрать — иначе первый кадр остался бы с пометкой о потере.
   */
  assetsVersion?: number;
}

export interface RichEditorApi {
  applyMark: (mark: EditorMarkId) => void;
  focus: () => void;
  /** Текст текущего выделения внутри редактора (`''` — выделения нет). */
  getSelectionText: () => string;
  /** Выделение с номером вхождения в видимом тексте (для разреза по разметке). */
  getSelection: () => TextSelection;
  /** Выделить фрагмент по тексту — подсветка цитаты из правой панели. */
  focusQuote: (quote: string) => void;
  /** Вставить иллюстрацию отдельным блоком после абзаца с кареткой. */
  insertImage: (assetId: string, caption: string) => void;
  /** Прокрутить к иллюстрации и подсветить её рамкой. */
  focusImage: (assetId: string) => void;
  /**
   * Подсветить N-е совпадение поиска: выделение и прокрутка к центру.
   *
   * В WYSIWYG подсветка — **выделение**, а не `<mark>` в дереве: служебный тег
   * попал бы в обратную сборку разметки и уехал бы в книгу (`utils/editorDom.ts`).
   * Совпадение, разорванное строчным тегом, не находится — честный промах лучше
   * подсветки не того места.
   */
  highlightMatch: (probe: string, occurrence?: number, caseSensitive?: boolean) => boolean;
  /** Выделить весь текст главы. */
  selectAll: () => void;
}

/** Ближайший блочный ребёнок корня: картинка встаёт блоком, а не внутрь абзаца. */
function rootChildOf(node: Node, root: HTMLElement): HTMLElement | null {
  let current: Node | null = node;
  while (current && current.parentNode !== root) current = current.parentNode;
  return current && current.nodeType === Node.ELEMENT_NODE ? (current as HTMLElement) : null;
}

/** Сколько раз `needle` встречается в `haystack` без перекрытий. */
function countTextOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) return count;
    count += 1;
    from = at + Math.max(1, needle.length);
  }
}

/** Первый текстовый узел редактора, в котором встречается начало цитаты. */
function findQuoteStart(root: HTMLElement, probe: string): { node: Text; offset: number } | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode() as Text | null;
  while (node) {
    const index = node.data.indexOf(probe);
    if (index >= 0) return { node, offset: index };
    node = walker.nextNode() as Text | null;
  }
  return null;
}

/**
 * WYSIWYG-редактор главы.
 *
 * DOM — источник правды «пока», разметка — источник правды «навсегда»: после
 * каждого ввода дерево сериализуется в авторскую строку и уходит в `onChange`.
 * Внешнее значение (`value` из стора) применяется **только** если оно не равно
 * последнему сериализованному — иначе пересборка дерева на каждом нажатии
 * сбрасывала бы каретку.
 *
 * Undo — нативный (`contenteditable`), debounce-сохранение — по-прежнему в
 * `ChapterEditor`: здесь нет ни таймеров, ни записи в книгу.
 */
export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  value,
  onChange,
  placeholder,
  className,
  apiRef,
  scrollRef,
  leading,
  grow = false,
  textAlign = 'left',
  resolveImage,
  assetsVersion = 0,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const lastSerialized = useRef(value);
  // Резолвер читается в момент сборки дерева: эффекты с пустыми зависимостями
  // не должны «застывать» на первом рендере.
  const resolveImageRef = useRef(resolveImage);
  resolveImageRef.current = resolveImage;
  const buildFragment = useCallback(
    (markup: string) =>
      editorMarkupToFragment(markup, document, {
        resolveImage: assetId => resolveImageRef.current?.(assetId),
      }),
    []
  );
  // Первый проход после монтирования не пересобираем: значение уже отрисовано.
  const lastAssetsRef = useRef(assetsVersion);

  /**
   * Стабильный callback-ref: узел прокрутки сообщается наверх только при
   * монтировании и размонтировании. Инлайновая стрелка в `ref` вызывалась бы с
   * `null` на каждом рендере, а состояние хоста в `ChapterEditor` дёргалось бы
   * без причины. В режиме `grow` скроллит обёртка — она и есть хост прокрутки.
   */
  const setRootRef = useCallback(
    (node: HTMLDivElement | null) => {
      rootRef.current = node;
      if (!grow) scrollRef?.(node);
    },
    [scrollRef, grow]
  );

  const setScrollHostRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (grow) scrollRef?.(node);
    },
    [scrollRef, grow]
  );

  /**
   * Записать текущее дерево в разметку и отдать наверх.
   *
   * Перед сериализацией обновляем разметку реплик: без этого новый абзац,
   * начатый с тире, до перерисовки оставался бы с отступом повествования.
   */
  const emitChange = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    markDialogueBlocks(root);
    const markup = domToEditorMarkup(root);
    lastSerialized.current = markup;
    onChange(markup);
  }, [onChange]);

  // Первичная отрисовка: значение пришло из книги.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.replaceChildren(buildFragment(lastSerialized.current));
    markDialogueBlocks(root);
  }, [buildFragment]);

  // Внешние изменения (генерация, откат, смена главы) — пересобираем дерево.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (value === lastSerialized.current) return;
    root.replaceChildren(buildFragment(value));
    markDialogueBlocks(root);
    lastSerialized.current = value;
  }, [value, buildFragment]);

  // Вложения дочитались из хранилища: пересобираем дерево из той же разметки,
  // чтобы вместо «файл не найден» появилась картинка. Разметка не меняется.
  useEffect(() => {
    if (lastAssetsRef.current === assetsVersion) return;
    lastAssetsRef.current = assetsVersion;
    const root = rootRef.current;
    if (!root) return;
    const caret = captureCaret(root);
    root.replaceChildren(buildFragment(lastSerialized.current));
    markDialogueBlocks(root);
    restoreCaret(root, caret);
  }, [assetsVersion, buildFragment]);

  const applyMark = useCallback(
    (mark: EditorMarkId) => {
      const root = rootRef.current;
      if (!root) return;
      // Копия диапазона снимается **до** `focus()`: в части браузеров фокус
      // сбрасывает выделение в конец поля, и марка ставилась бы не туда.
      const current = window.getSelection();
      const saved = current && current.rangeCount > 0 ? current.getRangeAt(0).cloneRange() : null;
      const savedInside = saved ? root.contains(saved.commonAncestorContainer) : false;
      root.focus();
      const selection = window.getSelection();
      if (!selection) return;
      if (saved && savedInside) {
        selection.removeAllRanges();
        selection.addRange(saved);
      } else if (
        selection.rangeCount === 0 ||
        !root.contains(selection.getRangeAt(0).commonAncestorContainer)
      ) {
        // Каретки нет (панель нажата до фокуса) — ставим её в конец текста.
        const range = document.createRange();
        range.selectNodeContents(root);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      const active = window.getSelection();
      if (!active) return;
      const changed = applyMarkToDomSelection(root, active, mark);
      if (changed) emitChange();
    },
    [emitChange]
  );

  /** Выделение внутри редактора: чужой текст страницы меткой не становится. */
  const getSelectionText = useCallback(() => {
    const root = rootRef.current;
    const selection = window.getSelection();
    if (!root || !selection || selection.rangeCount === 0) return '';
    const range = selection.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return '';
    return selection.toString().trim();
  }, []);

  /**
   * Выделение с номером вхождения в видимом тексте до начала выделения.
   * По нему `chapterScenes` находит то же вхождение в исходной разметке, не
   * путая повторяющиеся фразы.
   */
  const getSelection = useCallback((): TextSelection => {
    const root = rootRef.current;
    const selection = window.getSelection();
    if (!root || !selection || selection.rangeCount === 0) return { text: '' };
    const range = selection.getRangeAt(0);
    if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) {
      return { text: '' };
    }
    const text = selection.toString().trim();
    if (!text) return { text: '' };
    const beforeRange = document.createRange();
    beforeRange.selectNodeContents(root);
    beforeRange.setEnd(range.startContainer, range.startOffset);
    const before = beforeRange.toString();
    return { text, occurrence: countTextOccurrences(before, text) };
  }, []);

  /**
   * Подсветка цитаты: ищем начало фрагмента по текстовым узлам (цитата может
   * пересекать границу абзаца), выделяем и прокручиваем к нему.
   */
  const focusQuote = useCallback((quote: string) => {
    const root = rootRef.current;
    const probe = (quote || '').trim().slice(0, 40);
    if (!root || !probe) return;
    const start = findQuoteStart(root, probe);
    if (!start) return;
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(start.node, Math.min(start.node.data.length, start.offset + probe.length));
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    root.focus();
    (range.startContainer.parentElement ?? root).scrollIntoView({ block: 'center' });
  }, []);

  /**
   * Вставка иллюстрации в WYSIWYG: `figure` встаёт отдельным блоком сразу после
   * абзаца с кареткой (картинка блочная — внутрь абзаца её не поставить), а
   * каретка уходит в следующий блок, чтобы можно было продолжать писать.
   */
  const insertImage = useCallback(
    (assetId: string, caption: string) => {
      const root = rootRef.current;
      if (!root) return;
      root.focus();
      const selection = window.getSelection();
      const range =
        selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
      const figure = createImageFigure(document, { assetId, caption }, {
        resolveImage: id => resolveImageRef.current?.(id),
      });
      const anchor =
        range && root.contains(range.commonAncestorContainer)
          ? rootChildOf(range.startContainer, root)
          : null;
      if (anchor) anchor.after(figure);
      else root.appendChild(figure);

      let next = figure.nextElementSibling as HTMLElement | null;
      if (!next) {
        next = document.createElement('div');
        next.appendChild(document.createElement('br'));
        figure.after(next);
      }
      const caret = document.createRange();
      caret.setStart(next, 0);
      caret.collapse(true);
      selection?.removeAllRanges();
      selection?.addRange(caret);
      emitChange();
    },
    [emitChange]
  );

  /** Подсветка иллюстрации из правой панели: прокрутить и коротко обвести. */
  const focusImage = useCallback((assetId: string) => {
    const root = rootRef.current;
    if (!root) return;
    const figure = root.querySelector<HTMLElement>(`figure[data-asset-id="${assetId}"]`);
    if (!figure) return;
    figure.scrollIntoView({ block: 'center' });
    figure.classList.add('ring-2', 'ring-primary/40');
    window.setTimeout(() => figure.classList.remove('ring-2', 'ring-primary/40'), 1200);
  }, []);

  /** Поиск в WYSIWYG: выделение активного совпадения и прокрутка к центру. */
  const highlightMatch = useCallback(
    (probe: string, occurrence = 0, caseSensitive = true) => {
      const root = rootRef.current;
      if (!root || !probe) return false;
      const found = findTextPosition(root, probe, occurrence, caseSensitive);
      if (!found) return false;
      const range = document.createRange();
      range.setStart(found.node, found.offset);
      range.setEnd(found.node, Math.min(found.node.data.length, found.offset + probe.length));
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      (found.node.parentElement ?? root).scrollIntoView({ block: 'center' });
      return true;
    },
    []
  );

  const selectAll = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    root.focus();
    const range = document.createRange();
    range.selectNodeContents(root);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, []);

  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      applyMark,
      focus: () => rootRef.current?.focus(),
      getSelectionText,
      getSelection,
      focusQuote,
      insertImage,
      focusImage,
      highlightMatch,
      selectAll,
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef, applyMark, getSelectionText, getSelection, focusQuote, insertImage, focusImage, highlightMatch, selectAll]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const mark = resolveMarkShortcut(event);
    if (!mark) return;
    event.preventDefault();
    applyMark(mark);
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    const text = event.clipboardData.getData('text/plain');
    if (!text) return;
    insertPlainText(text);
    const root = rootRef.current;
    if (root) normalizeDom(root);
    emitChange();
  };

  return (
    <div
      ref={setScrollHostRef}
      data-testid="editor-scroll-host"
      className={cn(
        'relative flex min-h-0 flex-1 flex-col',
        // `grow`: скроллит обёртка — название главы уезжает вместе с текстом.
        grow && 'overflow-y-auto scrollbar-none',
        className
      )}
    >
      {leading}

      <div className={cn('relative', grow ? 'flex-1' : 'min-h-0 flex-1')}>
        {value.trim() === '' && placeholder && (
          <p
            aria-hidden
            className="manuscript-text pointer-events-none absolute inset-x-0 top-0 select-none text-muted-foreground"
          >
            {placeholder}
          </p>
        )}
        <div
          ref={setRootRef}
          role="textbox"
          aria-multiline="true"
          aria-label="Текст главы"
          data-testid="chapter-rich-editor"
          contentEditable
          suppressContentEditableWarning
          spellCheck
          onInput={emitChange}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onClick={event => {
            const target = event.target as HTMLElement | null;
            const sup = target?.closest?.('sup.footnote-ref') as HTMLElement | null;
            if (!sup) return;
            const number = Number(sup.getAttribute('data-footnote'));
            if (number > 0) {
              window.dispatchEvent(
                new CustomEvent('orichalc-focus-footnote', { detail: { number } })
              );
            }
          }}
          className={cn(
            RICH_TEXT_CLASS,
            textAlignClass(textAlign),
            // Литературный отступ первой строки абзаца — только слой показа
            // (см. `utils/editorDom.ts`, `markDialogueBlocks`).
            'prose-indent',
            'w-full pr-3 text-zinc-800 caret-primary outline-none scrollbar-none dark:text-zinc-200',
            // В `grow` высоту задаёт текст, но пустая глава должна оставаться
            // кликабельной на всю видимую область.
            grow ? 'min-h-[60vh] overflow-visible' : 'h-full overflow-y-auto',
            '[&_em]:italic [&_strong]:font-semibold [&_u]:underline',
            '[&_blockquote]:my-1 [&_blockquote]:border-l-2 [&_blockquote]:border-primary/40 [&_blockquote]:pl-3 [&_blockquote]:text-zinc-600 dark:[&_blockquote]:text-zinc-300',
            '[&_.system]:rounded [&_.system]:bg-primary/10 [&_.system]:px-1 [&_.system]:text-primary',
            // Иллюстрация: блок на всю ширину колонки, скруглённый край и
            // подпись снизу. `max-height: 70vh` держит вертикальный кадр в
            // пределах экрана, поэтому картинка не «плывёт» на всю прокрутку.
            '[&_figure]:my-4 [&_figure]:w-full [&_figure]:overflow-hidden [&_figure]:rounded-2xl',
            '[&_figure]:border [&_figure]:border-zinc-200/70 hover:[&_figure]:border-dashed dark:[&_figure]:border-zinc-800/70',
            '[&_figure_img]:h-auto [&_figure_img]:w-full [&_figure_img]:max-h-[70vh] [&_figure_img]:object-cover',
            '[&_figcaption]:px-3 [&_figcaption]:pb-2 [&_figcaption]:pt-1.5 [&_figcaption]:text-center',
            '[&_figcaption]:font-sans [&_figcaption]:text-2xs [&_figcaption]:text-muted-foreground',
            '[&_.chapter-figure__lost]:px-3 [&_.chapter-figure__lost]:py-6 [&_.chapter-figure__lost]:text-center',
            '[&_.chapter-figure__lost]:font-sans [&_.chapter-figure__lost]:text-2xs [&_.chapter-figure__lost]:text-muted-foreground'
          )}
        />
      </div>
    </div>
  );
};
