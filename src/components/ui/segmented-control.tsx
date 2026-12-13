import * as React from 'react';
import { cn } from '@/lib/utils';
import { SEGMENT_ACTIVE_CLASS } from './selection';

/**
 * Один сегмент полосы: подпись, необязательная иконка и счётчик.
 *
 * `count` помечен `aria-hidden`: доступное имя кнопки остаётся «Библиотека», а не
 * «Библиотека 240» — на этом держатся локаторы e2e (`{ name: 'Библиотека' }`).
 */
export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  /** Готовая иконка 14px: `<Icon className="h-3.5 w-3.5" />`. */
  icon?: React.ReactNode;
  /** Счётчик-пилюля справа от подписи (не входит в доступное имя). */
  count?: number | string;
  /** `data-testid` счётчика — на нём держатся e2e-проверки под-вкладок. */
  countTestId?: string;
  /** Подсказка сегмента (в т.ч. для неактивного). */
  title?: string;
  disabled?: boolean;
  testId?: string;
}

export interface SegmentedControlProps<T extends string> {
  /** `null` — ни один сегмент не выбран (канал ещё не определён). */
  value: T | null;
  onChange: (value: T) => void;
  options: ReadonlyArray<SegmentedOption<T>>;
  /** Обязателен: у полосы нет видимой подписи. */
  ariaLabel: string;
  /**
   * `md` — табы разделов, `sm` — фильтры, сортировки и области правки,
   * `xs` — строка рабочей зоны, `xxs` — та же строка, когда сегмент должен быть
   * ровно по высоте чипса пайплайна (28px в сборе).
   */
  size?: 'xxs' | 'xs' | 'sm' | 'md';
  /**
   * `group` — кнопки с `aria-pressed` (фильтры и под-вкладки);
   * `tabs` — дополнительно `role="tablist"/"tab"` + `aria-selected` (табы раздела).
   */
  semantics?: 'group' | 'tabs';
  /** Сегменты делят ширину поровну. */
  fill?: boolean;
  /** Горизонтальная прокрутка вместо сжатия подписей на узких экранах. */
  scroll?: boolean;
  className?: string;
  testId?: string;
}

/**
 * Плотность полосы: отступы дорожки и кегль сегмента — одно решение. Высота
 * сегмента плюс паддинги дорожки дают высоту всего контрола: `xxs` — 28px
 * (ровно чипс пайплайна), `xs` — 36px, `sm` — 28px с другими пропорциями.
 */
const SIZES = {
  xxs: { track: 'gap-0.5 p-0.5', segment: 'h-6 gap-1 px-2 text-2xs' },
  xs: { track: 'gap-1 p-1', segment: 'h-7 gap-1 px-2 text-2xs' },
  sm: { track: 'gap-1 p-1', segment: 'px-2.5 py-1.5 text-2xs' },
  md: { track: 'gap-1 p-1', segment: 'px-3 py-2 text-xs' },
} as const;

interface SegmentButtonProps<T extends string> {
  option: SegmentedOption<T>;
  active: boolean;
  isTabs: boolean;
  size: NonNullable<SegmentedControlProps<T>['size']>;
  scroll: boolean;
  fill: boolean;
  onChange: (value: T) => void;
}

/**
 * Один сегмент полосы. Отдельный компонент — ради `useId`: причина выключенности
 * связывается с кнопкой через `aria-describedby`, а id нужен на каждый сегмент.
 */
function SegmentButton<T extends string>({
  option,
  active,
  isTabs,
  size,
  scroll,
  fill,
  onChange,
}: SegmentButtonProps<T>) {
  const reasonId = React.useId();
  // Причина не должна жить только в `title`: у disabled-кнопки он не
  // показывается мышью и не читается клавиатурой. Тот же текст лежит рядом
  // (sr-only) и связан с кнопкой.
  const reason = option.disabled ? option.title : undefined;
  return (
    <>
      <button
        type="button"
        role={isTabs ? 'tab' : undefined}
        aria-selected={isTabs ? active : undefined}
        aria-pressed={isTabs ? undefined : active}
        aria-describedby={reason ? reasonId : undefined}
        title={option.title}
        disabled={option.disabled}
        data-testid={option.testId}
        onClick={() => onChange(option.id)}
        className={cn(
          'flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50',
          SIZES[size].segment,
          scroll && 'min-w-fit shrink-0',
          fill && 'flex-1',
          // Неактивный сегмент читается как текст, а не как «выключенный»:
          // `text-muted-foreground` в тёмной теме даёт 3,3:1 — маловато для подписи.
          // Активный — заливка `primary/10`, а не белая плашка: состояние
          // переключателя должно читаться без сравнения с белым фоном.
          active
            ? SEGMENT_ACTIVE_CLASS
            : 'text-muted-foreground hover:text-zinc-800 dark:hover:text-zinc-100'
        )}
      >
        {option.icon}
        {option.label}
        {option.count != null && (
          <span
            aria-hidden="true"
            data-testid={option.countTestId}
            className={cn('font-mono text-2xs', active ? 'text-primary' : 'text-muted-foreground')}
          >
            {option.count}
          </span>
        )}
      </button>
      {reason && (
        <span id={reasonId} className="sr-only">
          {reason}
        </span>
      )}
    </>
  );
}

/**
 * Единственный способ рисовать сегментированные переключатели (табы, фильтры,
 * сортировки, канал запуска). Активный сегмент — заливка `primary/10` с
 * акцентным текстом (`SEGMENT_ACTIVE_CLASS` в `ui/selection.ts`); сплошной
 * `bg-primary` у сегмента нет нигде (см. `docs/DESIGN_SYSTEM.md` §4).
 *
 * **Ручная полоса из `<button>` с `bg-zinc-100 p-1` — ошибка унификации**: её
 * ловит страж `manual-segment-strip`. Нужен новый вид полосы — добавьте размер
 * сюда, а не собирайте её на месте.
 */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  size = 'md',
  semantics = 'group',
  fill = false,
  scroll = false,
  className,
  testId,
}: SegmentedControlProps<T>) {
  const isTabs = semantics === 'tabs';
  return (
    <div
      role={isTabs ? 'tablist' : 'group'}
      aria-label={ariaLabel}
      data-testid={testId}
      className={cn(
        'flex items-center rounded-xl bg-zinc-100 dark:bg-zinc-800/60',
        SIZES[size].track,
        // Прокрутка ряда остаётся (узкий экран не должен сжимать подписи до
        // нечитаемого), но **без видимой полосы**: горизонтальная полоса под
        // рядом шагов читалась как «здесь что-то обрезано».
        scroll &&
          'overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className
      )}
    >
      {options.map(option => (
        <SegmentButton
          key={option.id}
          option={option}
          active={option.id === value}
          isTabs={isTabs}
          size={size}
          scroll={scroll}
          fill={fill}
          onChange={onChange}
        />
      ))}
    </div>
  );
}
