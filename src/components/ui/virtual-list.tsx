import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { computeAnchor, resolveAnchor } from '@/utils/virtualAnchor';

/** Оценка высоты строки до измерения (px); после измерения заменяется реальной. */
const DEFAULT_ROW_HEIGHT = 96;
/** Сколько строк докладывать сверх видимой области. */
const OVERSCAN_ROWS = 3;
/** Минимум для режима `fill`, пока контейнер не измерен (первый кадр). */
const MIN_FILL_HEIGHT = 240;

export interface VirtualScrollRequest {
  /** Номер строки списка, к которой надо прокрутить. */
  row: number;
  /**
   * Счётчик запросов. Без него повторный выбор той же строки (та же глава в
   * списке) не отличался бы от предыдущего состояния и прокрутка не срабатывала.
   */
  tick: number;
}

export interface VirtualListProps<T> {
  items: T[];
  /** Ключ строки (для стабильности измерений). */
  getKey: (item: T, index: number) => string;
  /** Рендер одной ячейки. */
  renderItem: (item: T, index: number) => React.ReactNode;
  /** Число колонок в строке (у карточек авторов на `2xl` — 3). */
  columns?: 1 | 2 | 3;
  /** Высота окна прокрутки (px). */
  height?: number;
  /**
   * Высота по контейнеру (`ResizeObserver`) вместо фиксированной `height`:
   * так список живёт в модалке любой высоты, включая лист на телефоне.
   */
  fill?: boolean;
  /** Запрос прокрутки к строке (номер строки, а не элемента при `columns > 1`). */
  scrollTo?: VirtualScrollRequest;
  /**
   * Начальное смещение прокрутки при появлении списка. Нужно там, где список
   * скрывается и показывается снова (переключение вида «Текст ↔ Список»):
   * иначе место чтения теряется на каждом переключении.
   */
  initialScrollTop?: number;
  /**
   * Начинать список сначала при смене состава строк (выдача поиска). Поток
   * текста ставит `false`: правка разметки не должна уводить читателя в начало
   * рукописи.
   */
  resetScrollOnChange?: boolean;
  /** Порог включения виртуализации: `items.length > threshold`. */
  threshold?: number;
  /** Текущее смещение прокрутки: нужно тому, кто хранит место чтения между видами. */
  onScroll?: (scrollTop: number) => void;
  /** Класс строки: сетка/отступы задаёт вызывающий код (используйте padding, не margin). */
  rowClassName?: string;
  className?: string;
  /** Строка данных для тестов: число видимых строк (для проверки виртуализации). */
  testId?: string;
}

interface MeasuredRowProps {
  /** Ключ строки: измерение живёт по нему, а не по номеру (номера съезжают). */
  rowKey: string;
  top: number;
  className?: string;
  onHeight: (rowKey: string, height: number) => void;
  children: React.ReactNode;
}

/**
 * Строка виртуализированного списка: абсолютное позиционирование внутри
 * спейсера и измерение реальной высоты через `ResizeObserver` (снимает
 * рассинхрон при раскрытии строк).
 */
const MeasuredRow: React.FC<MeasuredRowProps> = ({ rowKey, top, className, onHeight, children }) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => onHeight(rowKey, element.getBoundingClientRect().height);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [rowKey, onHeight]);

  return (
    <div ref={ref} style={{ position: 'absolute', top, left: 0, right: 0 }} className={className}>
      {children}
    </div>
  );
};

/**
 * Оконный список без внешних зависимостей: рендерит только видимые строки,
 * измеряет их высоты `ResizeObserver` и позиционирует абсолютно внутри спейсера.
 * Поддерживает 1–2 колонки, раскрытие строк, высоту по контейнеру (`fill`) и
 * программную прокрутку к строке (`scrollTo`). Малые списки (`items.length <=
 * threshold`) рендерятся целиком — без оверхеда виртуализации.
 */
export function VirtualList<T>({
  items,
  getKey,
  renderItem,
  columns = 1,
  height = 560,
  fill = false,
  scrollTo,
  initialScrollTop,
  resetScrollOnChange = true,
  threshold = 40,
  onScroll,
  rowClassName,
  className,
  testId = 'virtual-list',
}: VirtualListProps<T>) {
  const rows = useMemo(() => {
    const result: T[][] = [];
    for (let i = 0; i < items.length; i += columns) result.push(items.slice(i, i + columns));
    return result;
  }, [items, columns]);

  /**
   * Ключи строк. Высоты измеряются по ключу, а не по номеру: при удалении или
   * разделении главы номера съезжают, и замер «строка 7» описывал бы уже другой
   * абзац. Из-за этого все строки падали на оценку 96px, `scrollTop` оставался
   * числом, а содержимое уезжало вверх.
   */
  const rowKeys = useMemo(
    () => rows.map((row, index) => row.map((item, i) => getKey(item, index * columns + i)).join('|')),
    [rows, getKey, columns]
  );
  const signature = useMemo(() => rowKeys.join('§'), [rowKeys]);

  const heightsRef = useRef(new Map<string, number>());
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [, setVersion] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [measuredHeight, setMeasuredHeight] = useState(0);

  /** Ключи строк и их смещения — в ref, чтобы якорь читался без нового рендера. */
  const rowKeysRef = useRef<string[]>(rowKeys);
  const offsetsRef = useRef<number[]>([]);
  const totalRef = useRef(0);
  /** Последняя известная «первая видимая строка»: ключ и смещение внутри неё. */
  const anchorRef = useRef<{ key: string; delta: number } | null>(null);

  const rowHeight = useCallback(
    (index: number) => heightsRef.current.get(rowKeysRef.current[index] ?? '') ?? DEFAULT_ROW_HEIGHT,
    []
  );

  /** Запомнить якорь по текущему состоянию: вызывается на прокрутке и на старте. */
  const captureAnchor = useCallback(() => {
    const element = containerRef.current;
    if (!element) return;
    const anchor = computeAnchor(rowKeysRef.current, offsetsRef.current, element.scrollTop);
    if (anchor) anchorRef.current = anchor;
  }, []);

  useEffect(() => {
    // Набор строк сменился. Высоты по ключам остаются: строка, которая никуда не
    // делась, помнит свой размер. Если просили начинать сначала (выдача поиска)
    // — в начало; иначе возвращаем якорь: место чтения остаётся на экране.
    const element = containerRef.current;
    rowKeysRef.current = rowKeys;
    if (!element) return;

    if (resetScrollOnChange) {
      element.scrollTop = 0;
      setScrollTop(0);
      setVersion(version => version + 1);
      return;
    }

    const target = resolveAnchor(anchorRef.current, rowKeysRef.current, offsetsRef.current);
    if (target === null) {
      // Якорной строки больше нет (её удалили) — остаёмся на прежнем смещении.
      setScrollTop(element.scrollTop);
      setVersion(version => version + 1);
      return;
    }
    element.scrollTop = target;
    setScrollTop(target);
    setVersion(version => version + 1);
  }, [signature, resetScrollOnChange, rowKeys]);

  // Режим `fill`: высоту диктует родитель — модалка (и лист) меняют её свободно.
  useEffect(() => {
    const element = containerRef.current;
    if (!fill || !element) return;
    const measure = () => setMeasuredHeight(element.getBoundingClientRect().height);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [fill, signature]);

  const onHeight = useCallback((rowKey: string, value: number) => {
    const next = Math.max(1, Math.round(value));
    if (heightsRef.current.get(rowKey) === next) return;
    heightsRef.current.set(rowKey, next);
    setVersion(version => version + 1);
  }, []);

  const viewportHeight = fill
    ? Math.max(MIN_FILL_HEIGHT, Math.round(measuredHeight) || height)
    : height;

  // Смещения считаются всегда: по ним живут и якорь, и прокрутка, и полоса
  // прокрутки — включая невиртуализированный список (там они нужны якорю).
  const offsets: number[] = [];
  let total = 0;
  for (let i = 0; i < rows.length; i++) {
    offsets.push(total);
    total += rowHeight(i);
  }
  rowKeysRef.current = rowKeys;
  offsetsRef.current = offsets;
  totalRef.current = total;

  /**
   * Прыжок к строке. Первый шаг — по оценке высот (невидимые строки ещё не
   * измерены), дальше до трёх кадров уточнения: после отрисовки соседних строк
   * их реальные высоты меняют смещение, и без второго шага выбор 40-й главы из
   * 40 улетал в конец списка. Зависит только от запроса: правка разметки меняет
   * `rows.length`, но не должна возвращать прокрутку к последней главе.
   */
  useEffect(() => {
    const element = containerRef.current;
    if (!scrollTo || !element) return;
    const offsetOf = (row: number) => {
      let top = 0;
      for (let index = 0; index < row; index += 1) top += rowHeight(index);
      return top;
    };
    const apply = () => {
      const target = offsetOf(scrollTo.row);
      const node = containerRef.current;
      if (!node) return;
      if (Math.abs(node.scrollTop - target) <= 1) return;
      node.scrollTop = target;
      setScrollTop(target);
    };
    apply();
    let frames = 0;
    let handle = 0;
    const refine = () => {
      frames += 1;
      apply();
      if (frames < 3) handle = requestAnimationFrame(refine);
    };
    handle = requestAnimationFrame(refine);
    return () => cancelAnimationFrame(handle);
  }, [scrollTo, rowHeight]);

  // Восстановление места чтения при появлении списка (переключение вида).
  const initialScrollTopRef = useRef(initialScrollTop);
  useEffect(() => {
    const element = containerRef.current;
    const restore = initialScrollTopRef.current;
    if (!element || !restore) return;
    element.scrollTop = restore;
    setScrollTop(restore);
    // Только при монтировании: дальше позицией управляет якорь.
  }, []);

  const virtualize = items.length > threshold;

  if (!virtualize) {
    // Невиртуализированная ветка тоже должна прокручиваться сама: иначе на
    // короткой рукописи текст просто вылезал на панель настроек под ним.
    return (
      <div
        ref={containerRef}
        className={cn('overflow-y-auto scrollbar-soft', className)}
        style={fill ? { height: '100%' } : { height: viewportHeight, maxHeight: viewportHeight }}
        data-testid={testId}
        onScroll={event => {
          setScrollTop(event.currentTarget.scrollTop);
          captureAnchor();
          onScroll?.(event.currentTarget.scrollTop);
        }}
      >
        {rows.map((row, rowIndex) => (
          <div key={rowKeys[rowIndex] ?? rowIndex} className={rowClassName}>
            {row.map((item, columnIndex) => renderItem(item, rowIndex * columns + columnIndex))}
          </div>
        ))}
      </div>
    );
  }

  const viewBottom = scrollTop + viewportHeight;
  let start = 0;
  for (let i = 0; i < rows.length; i++) {
    if (offsets[i] + rowHeight(i) >= scrollTop) {
      start = i;
      break;
    }
    start = i;
  }
  start = Math.max(0, start - OVERSCAN_ROWS);

  let end = start;
  for (let i = start; i < rows.length; i++) {
    end = i + 1;
    if (offsets[i] > viewBottom) break;
  }
  end = Math.min(rows.length, end + OVERSCAN_ROWS);

  return (
    <div
      ref={containerRef}
      className={cn('overflow-y-auto scrollbar-soft', className)}
      style={fill ? { height: '100%' } : { height: viewportHeight }}
      onScroll={event => {
        setScrollTop(event.currentTarget.scrollTop);
        captureAnchor();
        onScroll?.(event.currentTarget.scrollTop);
      }}
      data-testid={testId}
    >
      <div style={{ height: total, position: 'relative' }}>
        {rows.slice(start, end).map((row, offset) => {
          const rowIndex = start + offset;
          return (
            <MeasuredRow
              key={rowKeys[rowIndex] ?? rowIndex}
              rowKey={rowKeys[rowIndex] ?? String(rowIndex)}
              top={offsets[rowIndex]}
              onHeight={onHeight}
              className={rowClassName}
            >
              {row.map((item, columnIndex) => renderItem(item, rowIndex * columns + columnIndex))}
            </MeasuredRow>
          );
        })}
      </div>
    </div>
  );
}
