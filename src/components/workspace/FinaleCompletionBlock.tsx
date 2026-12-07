import React from 'react';
import { Button } from '../ui/button';
import { cn } from '@/lib/utils';
import { CheckCircle2 } from 'lucide-react';

interface FinaleCompletionBlockProps {
  /** Аудит пройден: от этого зависит тон блока и подпись. */
  passed: boolean;
  /** Когда книга помечена завершённой (флаг живёт в документе книги). */
  completedAt?: number;
  /** Причины, по которым аудит не пройден: их же показывает подтверждение. */
  reasons: string[];
  busy?: boolean;
  onMarkCompleted?: () => void;
  onClearCompleted?: () => void;
}

/**
 * Блок «Отметить книгу завершённой» — решение о **книге**, а не о финале.
 *
 * Поэтому он живёт только в аудите и только когда финал написан: до финала его
 * нет вовсе, а не «есть, но с предупреждением». Подтверждение при непройденном
 * аудите спрашивает автор, а не блокирует действие: это право автора.
 */
export const FinaleCompletionBlock: React.FC<FinaleCompletionBlockProps> = ({
  passed,
  completedAt,
  reasons,
  busy,
  onMarkCompleted,
  onClearCompleted,
}) => {
  if (!passed && !completedAt && !onMarkCompleted && !onClearCompleted) return null;

  return (
    <div
      data-testid="finale-completion-block"
      data-audit-passed={passed ? 'true' : 'false'}
      className={cn(
        'flex flex-col gap-3 rounded-2xl border p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between',
        completedAt
          ? 'border-success/25 bg-success/10 dark:border-success/30 dark:bg-success/15'
          : passed
            ? 'border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/50'
            : 'border-warning/30 bg-warning/10 dark:border-warning/35 dark:bg-warning/15'
      )}
    >
      <div className="min-w-0">
        <div
          className={cn(
            'flex items-center gap-2 text-xs font-semibold',
            !completedAt && !passed
              ? 'text-warning dark:text-warning'
              : 'text-zinc-800 dark:text-zinc-100'
          )}
        >
          <CheckCircle2
            className={cn('h-4 w-4 shrink-0', passed || completedAt ? 'text-success' : 'text-warning')}
          />
          {completedAt
            ? 'Книга отмечена завершённой'
            : passed
              ? 'Финал целостен — можно завершить книгу'
              : 'Финал не прошёл аудит'}
        </div>
        {!completedAt && !passed && reasons.length > 0 && (
          <ul
            data-testid="finale-completion-reasons"
            className="mt-1 space-y-0.5 text-2xs leading-snug text-warning dark:text-warning"
          >
            {reasons.map(reason => (
              <li key={reason}>· {reason}</li>
            ))}
          </ul>
        )}
        <p className="mt-0.5 text-2xs leading-snug text-muted-foreground">
          {completedAt
            ? 'Саммари произведения и запуск продолжения цикла — на карточке в менеджере проектов.'
            : passed
              ? 'Отметка открывает саммари произведения и продолжение цикла.'
              : 'Книгу можно завершить и так — отметка открывает саммари и продолжение цикла.'}
        </p>
      </div>

      {completedAt ? (
        <Button
          variant="outline"
          size="sm"
          onClick={onClearCompleted}
          disabled={busy}
          className="rounded-xl text-xs"
        >
          Снять отметку
        </Button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={onMarkCompleted}
          disabled={busy || !onMarkCompleted}
          data-testid="finale-mark-completed"
          className={cn(
            'gap-1.5 rounded-xl text-xs font-semibold',
            passed
              ? 'border-success/25 text-success hover:bg-success/90 hover:text-success-foreground dark:border-success/30 dark:text-success dark:hover:bg-success/90 dark:hover:text-success-foreground'
              : 'border-warning/30 text-warning hover:bg-warning/90 hover:text-warning-foreground dark:border-warning/35 dark:text-warning'
          )}
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Отметить книгу завершённой
        </Button>
      )}
    </div>
  );
};
