import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Плитка шага мастера — единица разметки вместо «простыни» секций.
 *
 * Почему плитка, а не секция: прежний шаг был одним столбцом, и чтобы дойти до
 * «Идеи», автор прокручивал жанры, 240 авторов и аудиторию. Сетка плиток даёт
 * обзор шага в один–два экрана, а содержимое раскрывается внутри той же плитки.
 *
 * Сетка — **две колонки** на десктопе: три давали клетки по ~230px и дырки там,
 * где сумма `span` не делилась на три. Теперь каждая плитка занимает половину
 * строки или всю строку, и пустых клеток не бывает по построению.
 */
export interface WizardTileProps {
  icon: LucideIcon;
  title: string;
  /** Одна строка сводки: что уже выбрано. Полное название не усекается. */
  summary?: string;
  /**
   * `data-testid` сводки. Нужен, когда сводка — единственное место факта
   * (название набора): сценарий читает его именно из шапки плитки, а не из
   * второй копии в теле.
   */
  summaryTestId?: string;
  /** Действие в шапке плитки («Выбрать», «Сменить»). */
  action?: ReactNode;
  /** Раскрыта ли плитка изначально. */
  defaultOpen?: boolean;
  /** Раскрывается ли плитка вообще: без содержимого шапка — просто заголовок. */
  collapsible?: boolean;
  span?: 1 | 2;
  /** Требует внимания: подсвечиваем рамку (например, пустое обязательное поле). */
  highlight?: boolean;
  testId?: string;
  children?: ReactNode;
}

const SPAN_CLASS: Record<1 | 2, string> = {
  1: 'md:col-span-1',
  2: 'md:col-span-2',
};

export function WizardTileGrid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 items-stretch gap-2.5 md:grid-cols-2">{children}</div>
  );
}

export function WizardTile({
  icon: Icon,
  title,
  summary,
  summaryTestId,
  action,
  defaultOpen = false,
  collapsible = true,
  span = 1,
  highlight = false,
  testId,
  children,
}: WizardTileProps) {
  const [open, setOpen] = useState(defaultOpen || !collapsible);
  const hasBody = Boolean(children);

  return (
    <section
      data-testid={testId}
      data-open={hasBody ? open : undefined}
      className={cn(
        'flex h-full min-w-0 flex-col rounded-2xl border bg-white p-3 transition-colors dark:bg-zinc-900',
        highlight
          ? 'border-primary/40 ring-1 ring-primary/15'
          : 'border-zinc-200/80 dark:border-zinc-800',
        SPAN_CLASS[span]
      )}
    >
      <div className="flex items-start gap-2">
        {/* Иконка без квадратной подложки: заголовок плитки — текст, а не кнопка.
            Тон нейтральный: `primary` остаётся действию и выбранному состоянию,
            иначе акцент стоял у каждой плитки сразу и не значил ничего. */}
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">{title}</div>
          {summary && (
            <div
              data-testid={summaryTestId}
              className="break-words text-2xs text-muted-foreground"
              title={summary}
            >
              {summary}
            </div>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
        {hasBody && collapsible && (
          <button
            type="button"
            onClick={() => setOpen(value => !value)}
            aria-expanded={open}
            aria-label={open ? `Свернуть «${title}»` : `Раскрыть «${title}»`}
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} />
          </button>
        )}
      </div>

      {hasBody && open && <div className="mt-3 min-w-0 space-y-2.5">{children}</div>}
    </section>
  );
}
