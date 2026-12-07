import React from 'react';
import { GitBranch } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { NarrativeBranch } from '../../../types/book';

/**
 * Пилюля ветки в дереве глав.
 *
 * Ветка — не глава, поэтому она не получает номер и не участвует в
 * перетаскивании: пилюля только называет группу вариантов. Число в ней —
 * сколько глав-вариантов в книге, чтобы группа «из одной строки» не выглядела
 * недоделанной.
 */
export const BranchPill: React.FC<{
  branch: NarrativeBranch;
  count?: number;
  className?: string;
  testId?: string;
}> = ({ branch, count, className, testId }) => (
  <span
    data-testid={testId ?? 'chapter-branch-pill'}
    title={`Ветка «${branch.title}»: вариантные главы не входят в основной сюжет`}
    className={cn(
      'inline-flex max-w-full items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-2xs font-semibold text-primary',
      className
    )}
  >
    <GitBranch className="h-3 w-3 shrink-0" />
    <span className="truncate">{branch.title}</span>
    {typeof count === 'number' && count > 0 && (
      <span className="shrink-0 tabular-nums opacity-70">{count}</span>
    )}
  </span>
);

BranchPill.displayName = 'BranchPill';
