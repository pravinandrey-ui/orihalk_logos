import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { focusRingClass, HOVER_SURFACE } from './selection';

export interface CollapsibleSectionProps {
  /** Управляемое состояние раскрытия. Если не задано — компонент держит своё. */
  open?: boolean;
  /** Начальное состояние в неуправляемом режиме. */
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Кликабельная часть шапки: иконка, заголовок, счётчики. */
  header: React.ReactNode;
  /** Правый слот шапки вне кнопки-тоггла (кнопки действий — не вкладываем в кнопку). */
  actions?: React.ReactNode;
  /** Подсказка под шапкой, видна только в свёрнутом виде. */
  collapsedPreview?: React.ReactNode;
  /**
   * `plain` — голая шапка-строка (настройки, ссылки, вложенные списки).
   * `block` — самостоятельный блок правой панели: шапка на подложке с нижней
   * границей, тело с отступами. Плотность задаётся здесь, а не в каждом
   * вызывающем: иначе шапки секций разъезжаются по высоте на 2–4px.
   */
  appearance?: 'plain' | 'block';
  /** Классы внешнего контейнера. */
  className?: string;
  /**
   * Классы строки шапки. Нужны там, где шапка и тело должны нести **одинаковые**
   * вертикальные отступы (`ChatPromptBlock`): иначе зазор есть только между ними.
   */
  headerClassName?: string;
  /** Классы внутреннего (анимируемого) блока. */
  contentClassName?: string;
  children?: React.ReactNode;
}

/**
 * Лёгкий сворачиваемый блок: кнопка-шапка, шеврон справа и анимация высоты через
 * `grid-template-rows: 0fr → 1fr`. Готовый `accordion`/`collapsible` в проект не
 * подключён, а дефолтные shadcn-компоненты не шипаем — поэтому примитив свой.
 *
 * Порядок шапки — `header → actions → шеврон`: шеврон всегда крайний справа, даже
 * когда у раздела есть кнопки действий (раньше он «уезжал» в середину строки).
 */
export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  open,
  defaultOpen = false,
  onOpenChange,
  header,
  actions,
  collapsedPreview,
  appearance = 'plain',
  className,
  headerClassName,
  contentClassName,
  children,
}) => {
  const [internalOpen, setInternalOpen] = React.useState(defaultOpen);
  const isControlled = open !== undefined;
  const isOpen = isControlled ? open : internalOpen;
  const contentId = React.useId();

  const toggle = () => {
    if (!isControlled) setInternalOpen(!isOpen);
    onOpenChange?.(!isOpen);
  };

  const isBlock = appearance === 'block';

  return (
    <section
      className={cn(
        isBlock
          ? 'overflow-hidden rounded-xl border border-zinc-200/70 dark:border-zinc-800/70'
          : 'space-y-2',
        className
      )}
    >
      {/* `flex-wrap` + `basis-40` у шапки: когда действий в строке много (промпт,
          чат, «Скопировать»), они переносятся на вторую строку, а не сжимают
          заголовок до «П…». Шеврон остаётся `shrink-0` и внутри рамки. */}
      <div
        className={cn(
          'flex flex-wrap items-center gap-1.5',
          isBlock &&
            'border-b border-zinc-200/70 bg-zinc-50/70 px-3 py-2 dark:border-zinc-800/70 dark:bg-zinc-900/40',
          headerClassName
        )}
      >
        <button
          type="button"
          onClick={toggle}
          aria-expanded={isOpen}
          aria-controls={contentId}
          className={cn(
            'group flex min-w-0 flex-1 basis-40 items-center gap-2 rounded-xl px-1 py-0.5 text-left transition-colors',
            // Единый hover приложения: у строки, иконки и вкладки одна и та же пара.
            HOVER_SURFACE,
            focusRingClass
          )}
        >
          {header}
        </button>
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
        {/* Шеврон — всегда последний элемент справа, после кнопок действий: шапка
            остаётся кликабельной, но раскрытие не «прыгает» вместе с действиями. */}
        {/* Второй вход в то же действие: `aria-expanded` уже несёт шапка, поэтому
            у шеврона только имя — иначе скринридер слышал бы два переключателя. */}
        <button
          type="button"
          onClick={toggle}
          aria-label={isOpen ? 'Свернуть раздел' : 'Развернуть раздел'}
          data-testid="collapsible-section-chevron"
          className="shrink-0 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-zinc-100/70 hover:text-zinc-700 dark:hover:bg-zinc-900/60 dark:hover:text-zinc-200"
        >
          <ChevronRight
            className={cn(
              'h-3.5 w-3.5 transition-transform duration-200',
              isOpen && 'rotate-90'
            )}
          />
        </button>
      </div>

      {/* Превью свёрнутого блока живёт в теле секции: у `block` ему нужны те же
          отступы, что и шапке, иначе строка липнет к рамке. */}
      {!isOpen && collapsedPreview ? (
        <div className={cn(isBlock && 'px-3 py-2')}>{collapsedPreview}</div>
      ) : null}

      <div
        id={contentId}
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-200 ease-out',
          isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        )}
      >
        <div
          className={cn(
            'min-h-0 overflow-hidden',
            isBlock && 'px-3 py-2.5',
            contentClassName
          )}
        >
          {children}
        </div>
      </div>
    </section>
  );
};
