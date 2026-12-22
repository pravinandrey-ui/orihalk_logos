import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';

/**
 * Пустое состояние = строка, а не рамка на пол-экрана.
 *
 * Язык интерфейса (`docs/DESIGN_SYSTEM.md`, «Пять правил»): пустой блок — это
 * `bg-zinc-50` без рамки и без пунктира, справа — глагол действия
 * («показать», «открыть», «+ Добавить»). Пунктирная рамка осталась ровно в двух
 * ролях — drop-зона загрузки файла и «шаг ещё не выполнен» в прогресс-полосе.
 *
 * Одна форма на все секции («идей нет», «персонажи не добавлены», «меток нет»),
 * чтобы «одинаково» держалось кодом, а не привычкой автора разметки.
 */
export interface EmptyRowProps {
  /** Иконка типа объекта, а не действие: действие — это `action`. */
  icon?: LucideIcon;
  children: React.ReactNode;
  /** Глагол справа: «показать», «открыть», «+ Добавить». */
  action?: React.ReactNode;
  /** Клик по всей строке; без него строка — обычный `<div>`. */
  onClick?: () => void;
  testId?: string;
  className?: string;
}

const EMPTY_ROW_BASE =
  'flex min-h-9 w-full items-center gap-2 rounded-lg bg-zinc-50 px-3 py-2 text-xs leading-snug text-muted-foreground dark:bg-zinc-800/40';

export const EmptyRow: React.FC<EmptyRowProps> = ({
  icon: Icon,
  children,
  action,
  onClick,
  testId,
  className,
}) => {
  const content = (
    <>
      {Icon && <Icon className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500" />}
      <span className="min-w-0 flex-1 break-words text-left">{children}</span>
      {action != null && (
        <span className="shrink-0 font-medium text-primary dark:text-primary">{action}</span>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        data-testid={testId}
        className={cn(
          EMPTY_ROW_BASE,
          'transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800/70',
          className
        )}
      >
        {content}
      </button>
    );
  }

  return (
    <div data-testid={testId} className={cn(EMPTY_ROW_BASE, className)}>
      {content}
    </div>
  );
};

/**
 * Пустой **список** (а не строка секции): заголовок, пояснение и один вход —
 * кнопка. Пунктира нет: пустое состояние — это поверхность, а не «дырка».
 *
 * Пояснение — `text-2xs`: правило «карточка растёт по контенту» не означает
 * «абзац на пол-экрана» — это приглашение, а не документация.
 */
export interface EmptyBlockProps {
  title: string;
  hint?: React.ReactNode;
  action?: { label: string; onClick: () => void; testId?: string };
  testId?: string;
  className?: string;
}

export const EmptyBlock: React.FC<EmptyBlockProps> = ({
  title,
  hint,
  action,
  testId,
  className,
}) => (
  <div
    data-testid={testId}
    className={cn(
      'rounded-xl bg-zinc-50 px-4 py-6 text-center dark:bg-zinc-800/40',
      className
    )}
  >
    <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">{title}</p>
    {hint != null && (
      <p className="mx-auto mt-1 max-w-md text-2xs leading-relaxed text-muted-foreground">
        {hint}
      </p>
    )}
    {action && (
      <div className="mt-3 flex justify-center">
        <Button
          size="sm"
          onClick={action.onClick}
          data-testid={action.testId}
          className="rounded-xl text-xs"
        >
          {action.label}
        </Button>
      </div>
    )}
  </div>
);
