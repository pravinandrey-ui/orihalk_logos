import React from 'react';
import { Check, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { RevisionDiff } from '../../utils/revisionDiff';

/**
 * Факт ревизии вместо вопроса «оценить?».
 *
 * Раньше единственным следом ревизии был счётчик в журнале API. Теперь автор
 * видит, что именно произошло с текстом главы: сколько правок предложено,
 * сколько применилось и почему промахнулись остальные. При отказе якоря глава
 * переписывается целиком — это сказано прямо, иначе «применено 0» читалось бы
 * как сбой.
 */
export const RunRevisionDiff: React.FC<{
  diff: RevisionDiff | null;
  className?: string;
}> = ({ diff, className }) => {
  if (!diff || diff.total === 0) return null;

  const failed = diff.failed;
  return (
    <div
      data-testid="run-revision-diff"
      className={cn('rounded-xl border border-zinc-200/80 px-2.5 py-2 dark:border-zinc-800', className)}
    >
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs font-semibold text-zinc-700 dark:text-zinc-200">
        <span>Правок: {diff.total}</span>
        <span className="flex items-center gap-1 text-success">
          <Check className="h-3 w-3" aria-hidden /> применено {diff.applied}
        </span>
        {failed > 0 && (
          <span className="flex items-center gap-1 text-warning">
            <X className="h-3 w-3" aria-hidden /> не найдено {failed}
          </span>
        )}
      </p>
      {diff.aborted && (
        <p className="mt-1 text-2xs leading-snug text-muted-foreground">
          Якоря не сошлись, поэтому глава переписана целиком — частичных правок не бывает.
        </p>
      )}
      {diff.reasons.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-2xs text-muted-foreground">
          {diff.reasons.slice(0, 3).map((reason, index) => (
            <li key={`${reason}-${index}`}>· {reason}</li>
          ))}
        </ul>
      )}
      {!diff.aborted && diff.applied > 0 && (
        <p className="mt-1 text-2xs text-muted-foreground">
          Изменённые фрагменты подсвечены во вкладке «Текст главы».
        </p>
      )}
    </div>
  );
};
