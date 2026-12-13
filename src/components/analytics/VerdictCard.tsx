import React from 'react';
import type { BookScorecard, OverallVerdict, ScorecardCriterion } from '../../utils/bookScorecard';
import { cn } from '@/lib/utils';
import { PANEL, CARD_TITLE, criterionStatusLabel } from './analyticsFormat';

const TONE: Record<ScorecardCriterion['status'], string> = {
  ok: 'border-success/25 bg-success/10 text-success dark:border-success/30 dark:bg-success/15 dark:text-success',
  fail: 'border-danger/25 bg-danger/10 text-danger dark:border-danger/30 dark:bg-danger/15 dark:text-danger',
  unknown: 'border-zinc-200 bg-zinc-50 text-muted-foreground dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-muted-foreground',
};

const VERDICT_TONE: Record<OverallVerdict, string> = {
  'on-track': 'text-success dark:text-success',
  'at-risk': 'text-warning dark:text-warning',
  failing: 'text-danger dark:text-danger',
  insufficient: 'text-muted-foreground',
};

/**
 * Вердикт книги: шесть «пилюль» критериев и одна строка итога.
 *
 * Статус каждого критерия дублируется словом («в норме» / «просадка» / «нет
 * данных»): цвет — не единственный носитель смысла.
 */
export const VerdictCard: React.FC<{
  scorecard: BookScorecard;
  verdict: OverallVerdict;
  verdictText: string;
}> = ({ scorecard, verdict, verdictText }) => (
  <section
    data-testid="analytics-verdict"
    className={cn(PANEL, 'p-5')}
    aria-labelledby="analytics-verdict-title"
  >
    {/* Дублирующий счётчик «написано глав / просадок» убран: те же числа
        называет строка вердикта и карточки критериев. */}
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="analytics-verdict-title" className={CARD_TITLE}>
        Вердикт книги
      </h2>
    </div>

    <ul role="list" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {scorecard.criteria.map(criterion => (
        <li
          key={criterion.id}
          className={cn('rounded-2xl border px-3 py-2.5', TONE[criterion.status])}
        >
          <div className="text-2xs font-semibold uppercase tracking-wide">{criterion.label}</div>
          <div className="mt-0.5 text-xs font-bold">{criterionStatusLabel(criterion.status)}</div>
          <div className="mt-1 text-2xs leading-snug opacity-90">{criterion.value}</div>
        </li>
      ))}
    </ul>

    <p className={cn('mt-3 text-xs font-medium leading-snug', VERDICT_TONE[verdict])}>
      {verdictText}
    </p>
  </section>
);
