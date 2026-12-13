import React from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { cn } from '@/lib/utils';
import { STATUS_META, statusHint, type ChapterStatus } from './chapterTreeStatusUtils';

/**
 * Статусы глав и мелкие кнопки дерева.
 *
 * Вынесено из `ChapterTreeSidebar.tsx` по шву: статус нужен и полному дереву, и
 * свёрнутому рейлу (`ChapterTreeRail.tsx`), а сам боковой файл держится в бюджете
 * 400 строк. Данные статусов (`STATUS_META`, `getChapterStatus`, типы) живут в
 * `chapterTreeStatusUtils.ts` — компонентный файл экспортирует только компоненты.
 */

export type { ChapterStatus } from './chapterTreeStatusUtils';

export const StatusBadge: React.FC<{
  status: ChapterStatus;
  /**
   * «Мир по этой главе ещё не учтён» — отдельная отметка поверх статуса.
   *
   * В контуре «Я пишу сам» статус считает текст, а не свежесть Библии
   * (`chapterTreeStatusUtils.ts`), поэтому факт «мир не обновлён» обязан быть
   * виден отдельно — иначе он исчезает из интерфейса совсем. В остальных
   * контурах этот параметр не приходит: там незакрытый «Мир» — это
   * `in_progress`, то есть тот же факт уже в статусе.
   */
  worldPending?: boolean;
}> = ({ status, worldPending = false }) => {
  const meta = STATUS_META[status];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-testid="chapter-status"
          data-status={status}
          data-world-pending={worldPending ? 'true' : undefined}
          className={cn(
            'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-2xs font-medium whitespace-nowrap',
            meta.badge
          )}
        >
          <span className={cn('h-1.5 w-1.5 rounded-full', meta.dot)} />
          <span className="hidden xl:inline">{meta.label}</span>
          {worldPending && (
            <span
              data-testid="chapter-world-pending"
              className="h-1.5 w-1.5 rounded-full bg-warning"
            />
          )}
        </span>
      </TooltipTrigger>
      <TooltipContent side="right" className="max-w-[220px] text-xs leading-relaxed">
        <span className="font-semibold">{meta.label}. </span>
        {statusHint(status, worldPending)}
      </TooltipContent>
    </Tooltip>
  );
};

/**
 * Кнопка свёрнутого рейла: иконка с подсказкой справа.
 *
 * `className` переопределяет геометрию: кнопка в первой строке рейла держит ту же
 * высоту, что контролы верхней строки (`PANEL_HEADER_BTN`, 28px), а нумерованные
 * кнопки глав остаются 36px — это список, а не служебная строка.
 */
export const RailButton: React.FC<{
  label: string;
  onClick: () => void;
  active?: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ label, onClick, active, className, children }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button
        onClick={onClick}
        aria-label={label}
        className={cn(
          'flex h-9 w-9 items-center justify-center rounded-xl transition-colors',
          active
            ? 'bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
            : 'text-muted-foreground hover:bg-zinc-100 hover:text-zinc-900 dark:text-muted-foreground dark:hover:bg-zinc-800',
          className
        )}
      >
        {children}
      </button>
    </TooltipTrigger>
    <TooltipContent side="right" className="text-xs">
      {label}
    </TooltipContent>
  </Tooltip>
);
