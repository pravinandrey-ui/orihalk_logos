import React from 'react';
import { ArrowRight, Compass } from 'lucide-react';
import type { BookIssue } from '../../utils/bookIssue';
import { runIssueAction } from './diagnosticsUtils';
import { cn } from '@/lib/utils';
import { PANEL, CARD_TITLE, CARD_HINT } from './analyticsFormat';

/**
 * «Следующий шаг» — самая приоритетная достижимая причина одной фразой и одна
 * кнопка перехода.
 *
 * Порядок причин уже задан `sortIssues` (системные → уровень → достоверность),
 * поэтому карточка не вводит вторую сортировку: берётся первая причина, у
 * которой есть действие. Если таких нет — так и говорится, вместе с подсказкой,
 * что даст следующие данные, чтобы «нечего делать» не читалось как тупик.
 */
export const NextStepCard: React.FC<{ step: BookIssue | null }> = ({ step }) => (
  <section
    data-testid="analytics-next-step"
    className={cn(PANEL, 'p-5')}
    aria-labelledby="analytics-next-step-title"
  >
    <h2
      id="analytics-next-step-title"
      className={cn(CARD_TITLE, 'flex items-center gap-2')}
    >
      <Compass className="h-4 w-4 text-muted-foreground" />
      Следующий шаг
    </h2>

    {step ? (
      <>
        <p className="mt-2 text-xs font-semibold leading-snug text-zinc-800 dark:text-zinc-200">
          {step.title}
        </p>
        <p className={cn('mt-1', CARD_HINT)}>
          {step.detail ?? 'Это первое, что стоит поправить: остальные причины ниже.'}
        </p>
        {step.action && (
          <button
            type="button"
            onClick={() => runIssueAction(step.action!)}
            className="mt-3 flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-2xs font-semibold text-primary hover:border-primary/40 dark:border-zinc-800 dark:text-primary"
          >
            {step.action.label}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </>
    ) : (
      <>
        <p className="mt-2 text-xs font-semibold leading-snug text-zinc-800 dark:text-zinc-200">
          Делать пока нечего: критерии в норме
        </p>
        <p className={cn('mt-1', CARD_HINT)}>
          Следующие данные даст прогон ещё одной главы или оценка Критика — после них
          появятся новые причины или подтвердится, что книга держит курс.
        </p>
      </>
    )}
  </section>
);
