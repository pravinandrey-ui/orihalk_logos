import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { cn } from '@/lib/utils';
import {
  applyMarkToRange,
  formatImageMarker,
  parseEditorMarkup,
  parseImageMarker,
  type EditorMarkId,
  type EditorSegment,
} from '../../utils/editorMarkup';
import { splitByMatches, type TextMatch } from '../../utils/textSearch';
import type { TextSelection } from '../../utils/chapterScenes';
import { resolveMarkShortcut, textAlignClass } from './rich/richTextUtils';

/**
 * Метрики текста — один класс на оба слоя (поле и подсветку). Разъехавшиеся
 * шрифт, `line-height`, паддинги или `tab-size` дают «плывущую» каретку, поэтому
 * размеры и отступы живут здесь, а не в двух местах.
 */
export const EDITOR_TEXT_CLASS =
  'manuscript-text whitespace-pre-wrap break-words p-0 tracking-normal';

/**
 * Тон сегмента подсветки — только то, что не меняет метрики глифа: цвет, фон,
 * подчёркивание, тень. Курсив/полужирный/моно меняют ширину глифов, и переносы
 * слоя разошлись бы с полем, а каретка встала бы не там.
 */
const SEGMENT_CLASS: Record<EditorSegment['type'], string> = {
  text: '',
  italic: 'text-muted-foreground dark:text-zinc-400',
  bold: 'bg-primary/[0.07] text-zinc-900 dark:bg-primary/15 dark:text-zinc-50',
  underline: 'underline decoration-primary/40 decoration-2 underline-offset-2',
  quote: 'text-zinc-600 [box-shadow:inset_2px_0_0_hsl(var(--primary)/0.4)] dark:text-zinc-300',
  system: 'rounded bg-primary/10 text-primary [box-shadow:inset_0_0_0_1px_hsl(var(--primary)/0.25)]',
  // Иллюстрация в режиме «разметка видна» — служебная строка, и подсвечена она
  // как системный блок: честно отражает, что в тексте живёт маркер, а не проза.
  image:
    'rounded bg-zinc-500/10 text-zinc-600 [box-shadow:inset_0_0_0_1px_rgba(113,113,122,0.35)] dark:bg-zinc-400/10 dark:text-zinc-300',
  // Сноска: и метка `[^1]`, и строка-определение подсвечены одинаково — автор
  // видит, что это служебный текст, а не проза.
  footnote: 'rounded bg-primary/10 text-primary/90 dark:bg-primary/20',
  // Префикс списка подсвечивается как маркер: сама строка остаётся текстом.
  list: 'text-primary/80',
  // Разрыв сцены: знак структуры, поэтому по центру и разреженно.
  scene: 'block text-center tracking-[0.6em] text-muted-foreground',
};

/** API режима «разметка видна»: панель форматирования живёт в `ChapterEditor`. */
export interface MarkupEditorApi {
  applyMark: (mark: EditorMarkId) => void;
  focus: () => void;
  /** Текст текущего выделения (`''` — выделения нет): вход для метки стиля. */
  getSelectionText: () => string;
  /** Выделение с точными смещениями в исходной разметке. */
  getSelection: () => TextSelection;
  /** Выделить фрагмент по тексту — подсветка цитаты из правой панели. */
  focusQuote: (quote: string) => void;
  /** Вставить маркер иллюстрации отдельной строкой в позицию каретки. */
  insertImage: (assetId: string, caption: string) => void;
  /** Показать иллюстрацию: выделить её маркер в тексте. */
  focusImage: (assetId: string) => void;
  /** Выделить весь текст главы. */
  selectAll: () => void;
}

/** Вставка нового значения с нативным undo: `insertText`, иначе `setRangeText`. */
function replaceEditorValue(
  element: HTMLTextAreaElement,
  value: string,
  selectionStart: number,
  selectionEnd: number
) {
  element.focus();
  element.setSelectionRange(0, element.value.length);
  let applied: boolean;
  try {
    applied = document.execCommand('insertText', false, value);
  } catch {
    applied = false;
  }
  if (!applied) {
    element.setRangeText(value, 0, element.value.length, 'end');
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }
  element.setSelectionRange(selectionStart, selectionEnd);
}

interface MarkupTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Дополнительные классы поля (высота/прокрутка приходят от родителя). */
  className?: string;
  /** Мост к панели форматирования (рейл рендерит `ChapterEditor`). */
  apiRef?: React.MutableRefObject<MarkupEditorApi | null>;
  /** Хост прокрутки — поле; нужно внешнему `ScrollIndicator`. */
  scrollRef?: (element: HTMLElement | null) => void;
  /**
   * Первый блок внутри области прокрутки (телефон: название главы). Стоит
   * **внутри** скроллящегося полотна, поэтому уезжает наверх вместе с текстом.
   */
  leading?: React.ReactNode;
  /**
   * Расти по тексту вместо собственной прокрутки: тогда скроллит обёртка — и
   * название главы скроллится вместе с текстом. На планшете и компьютере
   * выключено: название закреплено в нескролливающейся зоне.
   */
  grow?: boolean;
  /** Выравнивание прозы: слева или по ширине. */
  textAlign?: 'left' | 'justify';
  /**
   * Совпадения поиска (абсолютные диапазоны в `value`). Считает их
   * `ChapterEditor` — здесь только подсветка и прокрутка к активному: одна
   * реализация поиска на панель и на слой.
   */
  searchMatches?: TextMatch[];
  /** Номер активного совпадения (0-based) — оно подсвечено сильнее. */
  searchActive?: number;
}

/**
 * Режим «разметка видна» — прежний редактор главы с живой подсветкой марок.
 *
 * Остаётся живым кодом, а не фолбэком «на всякий случай»: это осознанный режим
 * в Настройках для тех, кому нужны символы разметки на виду (и страховка от
 * поведения браузера в WYSIWYG). Запись одна и та же — `onChange` в `ChapterEditor`.
 *
 * Поле прозрачное (`text-transparent`) и рисует только каретку и выделение:
 * весь текст рисует зеркальный слой подсветки, поэтому цвет марок виден в самом
 * тексте, а не в отдельном предпросмотре.
 */
export const MarkupTextEditor: React.FC<MarkupTextEditorProps> = ({
  value,
  onChange,
  placeholder,
  className,
  apiRef,
  scrollRef,
  leading,
  grow = false,
  textAlign = 'left',
  searchMatches,
  searchActive = 0,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const scrollHostRef = useRef<HTMLDivElement | null>(null);

  /**
   * Стабильный callback-ref: узел прокрутки уходит наверх только при
   * монтировании. В режиме `grow` скроллит обёртка (текст растёт по высоте), в
   * обычном — само поле.
   */
  const setTextareaRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      textareaRef.current = node;
      if (!grow) scrollRef?.(node);
    },
    [scrollRef, grow]
  );

  const setScrollHostRef = useCallback(
    (node: HTMLDivElement | null) => {
      scrollHostRef.current = node;
      if (grow) scrollRef?.(node);
    },
    [scrollRef, grow]
  );

  // Ширина «жёлоба» прокрутки у поля и слоя должна совпадать, иначе переносы
  // разойдутся: измеряем реальную разницу `offsetWidth - clientWidth`.
  useEffect(() => {
    const element = textareaRef.current;
    const mirror = mirrorRef.current;
    if (!element || !mirror) return;
    const syncGutter = () => {
      const gutter = Math.max(0, element.offsetWidth - element.clientWidth);
      mirror.style.paddingRight = `${gutter + 12}px`;
    };
    syncGutter();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncGutter);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Читает только refs, поэтому ссылка стабильна и годится в зависимости эффекта.
  const syncScroll = useCallback(() => {
    const element = textareaRef.current;
    const content = contentRef.current;
    if (!element || !content) return;
    content.style.transform = `translate(${-element.scrollLeft}px, ${-element.scrollTop}px)`;
  }, []);

  // Текст изменился извне (генерация, откат версии) — подсветка идёт за полем.
  useEffect(() => {
    syncScroll();
  }, [value, syncScroll]);

  /**
   * Режим `grow`: поле растёт по содержимому, скроллит обёртка. Иначе внутренняя
   * прокрутка `textarea` не дала бы названию главы уехать вверх.
   */
  useEffect(() => {
    if (!grow) return;
    const element = textareaRef.current;
    if (!element) return;
    const resize = () => {
      element.style.height = 'auto';
      element.style.height = `${element.scrollHeight}px`;
      syncScroll();
    };
    resize();
    if (typeof ResizeObserver === 'undefined') return;
    // Наблюдаем за обёрткой, а не за полем: отклик на собственный рост поля дал
    // бы цикл «измерил → выставил высоту → снова измерил».
    const host = scrollHostRef.current;
    if (!host) return;
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    return () => observer.disconnect();
  }, [grow, value, syncScroll]);

  const applyMark = useCallback(
    (mark: EditorMarkId) => {
      const element = textareaRef.current;
      if (!element) return;
      const edit = applyMarkToRange(
        element.value,
        element.selectionStart ?? element.value.length,
        element.selectionEnd ?? element.value.length,
        mark
      );
      replaceEditorValue(element, edit.value, edit.selectionStart, edit.selectionEnd);
      syncScroll();
    },
    [syncScroll]
  );

  const getSelection = useCallback((): TextSelection => {
    const element = textareaRef.current;
    if (!element) return { text: '' };
    const rawStart = element.selectionStart ?? 0;
    const rawEnd = element.selectionEnd ?? rawStart;
    const raw = element.value.slice(rawStart, rawEnd);
    const text = raw.trim();
    if (!text) return { text: '' };
    const leading = raw.length - raw.trimStart().length;
    const start = rawStart + leading;
    return { text, start, end: start + text.length };
  }, []);

  /**
   * Выделение в `textarea` читается по индексам: у поля нет DOM-узлов текста,
   * поэтому `Range` и его прямоугольник недоступны — панель метки в этом режиме
   * выбирается в контекстном меню редактора.
   */
  const getSelectionText = useCallback(() => {
    const element = textareaRef.current;
    if (!element) return '';
    return element.value.slice(element.selectionStart ?? 0, element.selectionEnd ?? 0).trim();
  }, []);

  /** Подсветка цитаты: ставим выделение на найденный фрагмент и прокручиваем. */
  const focusQuote = useCallback((quote: string) => {
    const element = textareaRef.current;
    const probe = (quote || '').trim();
    if (!element || !probe) return;
    const index = element.value.indexOf(probe);
    if (index < 0) return;
    element.focus();
    element.setSelectionRange(index, index + probe.length);
  }, []);

  /**
   * Вставка иллюстрации: маркер живёт **отдельной строкой** — только тогда
   * `parseImageMarker` признает его блоком. Переводы строк добавляются, если их
   * нет, чтобы картинка не приклеилась к абзацу.
   */
  const insertImage = useCallback(
    (assetId: string, caption: string) => {
      const element = textareaRef.current;
      if (!element) return;
      const marker = formatImageMarker(assetId, caption);
      const start = element.selectionStart ?? element.value.length;
      const end = element.selectionEnd ?? start;
      const before = element.value.slice(0, start);
      const after = element.value.slice(end);
      const lead = before === '' || before.endsWith('\n') ? '' : '\n';
      const tail = after.startsWith('\n') || after === '' ? '' : '\n';
      const insert = `${lead}${marker}${tail}`;
      const caret = start + insert.length;
      replaceEditorValue(element, before + insert + after, caret, caret);
      syncScroll();
    },
    [syncScroll]
  );

  /** Подсветка иллюстрации: выделяем её маркер, чтобы автор видел, где она. */
  const focusImage = useCallback((assetId: string) => {
    const element = textareaRef.current;
    if (!element) return;
    let offset = 0;
    for (const line of element.value.split('\n')) {
      const marker = parseImageMarker(line);
      if (marker?.assetId === assetId) {
        element.focus();
        element.setSelectionRange(offset, offset + line.length);
        return;
      }
      offset += line.length + 1;
    }
  }, []);

  const selectAll = useCallback(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.focus();
    element.select();
  }, []);

  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      applyMark,
      focus: () => textareaRef.current?.focus(),
      getSelectionText,
      getSelection,
      focusQuote,
      insertImage,
      focusImage,
      selectAll,
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef, applyMark, getSelectionText, getSelection, focusQuote, insertImage, focusImage, selectAll]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const mark = resolveMarkShortcut(event);
    if (!mark) return;
    event.preventDefault();
    applyMark(mark);
  };

  /**
   * Куски слоя подсветки: сегменты разметки, разрезанные совпадениями поиска.
   *
   * Разрез нужен потому, что совпадение может лежать внутри марки (`*сло*во*`):
   * подсветка обязана попасть на те же символы, иначе подчёркнутый фрагмент
   * съедет относительно поля и каретка «поплывёт».
   */
  const pieces = useMemo(() => {
    const segments = parseEditorMarkup(value);
    const out: Array<{
      key: string;
      type: EditorSegment['type'];
      text: string;
      matchIndex?: number;
    }> = [];
    if (!searchMatches || searchMatches.length === 0) {
      segments.forEach((segment, index) =>
        out.push({ key: `s${index}`, type: segment.type, text: segment.text })
      );
      return out;
    }

    let offset = 0;
    segments.forEach((segment, segmentIndex) => {
      const local = searchMatches
        .map((match, index) => ({
          start: match.start - offset,
          end: match.end - offset,
          index,
        }))
        .filter(match => match.end > 0 && match.start < segment.text.length)
        .map(match => ({
          start: Math.max(0, match.start),
          end: Math.min(segment.text.length, match.end),
          index: match.index,
        }));

      if (local.length === 0) {
        out.push({ key: `s${segmentIndex}`, type: segment.type, text: segment.text });
      } else {
        splitByMatches(
          segment.text,
          local.map(match => ({ start: match.start, end: match.end }))
        ).forEach((part, partIndex) => {
          out.push({
            key: `s${segmentIndex}-${partIndex}`,
            type: segment.type,
            text: part.text,
            matchIndex:
              part.match && part.matchIndex !== undefined
                ? local[part.matchIndex]?.index
                : undefined,
          });
        });
      }
      offset += segment.text.length;
    });
    return out;
  }, [value, searchMatches]);

  // Активное совпадение всегда на экране: панель листает, текст идёт за ней.
  useEffect(() => {
    if (!searchMatches || searchMatches.length === 0) return;
    const node = contentRef.current?.querySelector('[data-match-active]') as HTMLElement | null;
    if (!node) return;
    const scroller = grow ? scrollHostRef.current : textareaRef.current;
    if (!scroller) return;
    // Считаем от прямоугольников, а не от `offsetTop`: `offsetParent` — не
    // прокручиваемое тело, и в режиме `grow` (со `leading` и `translate`)
    // смещение уезжало от реальной позиции строки.
    const top =
      node.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top +
      scroller.scrollTop;
    if (top < scroller.scrollTop || top > scroller.scrollTop + scroller.clientHeight - 40) {
      scroller.scrollTop = Math.max(0, top - scroller.clientHeight / 3);
    }
    syncScroll();
  }, [searchActive, searchMatches, grow, syncScroll]);

  return (
    <div
      ref={setScrollHostRef}
      data-testid="editor-scroll-host"
      className={cn(
        'relative flex min-h-0 flex-1 flex-col',
        // `grow`: скроллит обёртка вместе с названием главы.
        grow && 'overflow-y-auto scrollbar-none',
        className
      )}
    >
      {leading}

      <div className={cn('relative', grow ? 'flex-1' : 'min-h-0 flex-1')}>
        <div
          ref={mirrorRef}
          aria-hidden
          className={cn(
            EDITOR_TEXT_CLASS,
            textAlignClass(textAlign),
            'pointer-events-none absolute inset-0 select-none overflow-hidden text-zinc-800 dark:text-zinc-200'
          )}
        >
          <div ref={contentRef}>
            {pieces.map(piece => (
              <span
                key={piece.key}
                data-match-active={piece.matchIndex === searchActive ? 'true' : undefined}
                className={cn(
                  SEGMENT_CLASS[piece.type],
                  piece.matchIndex !== undefined &&
                    'bg-amber-200/70 text-zinc-900 dark:bg-amber-400/25 dark:text-zinc-50',
                  piece.matchIndex === searchActive && 'bg-primary/30 ring-1 ring-primary/40'
                )}
              >
                {piece.text}
              </span>
            ))}
            {/* Пустая последняя строка: без неё высота слоя отстаёт от поля. */}
            {'\n'}
          </div>
        </div>

        <textarea
          ref={setTextareaRef}
          value={value}
          onChange={event => onChange(event.target.value)}
          onScroll={syncScroll}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          // То же доступное имя, что у rich-редактора: режим показа не меняет
          // сущность поля для скринридера.
          aria-label="Текст главы"
          spellCheck
          rows={grow ? 1 : undefined}
          className={cn(
            EDITOR_TEXT_CLASS,
            textAlignClass(textAlign),
            'relative z-10 w-full resize-none border-0 bg-transparent pr-3 text-transparent caret-primary outline-none placeholder:font-sans placeholder:text-muted-foreground focus-visible:ring-0 scrollbar-none',
            grow ? 'overflow-hidden' : 'h-full overflow-y-auto'
          )}
        />
      </div>
    </div>
  );
};
