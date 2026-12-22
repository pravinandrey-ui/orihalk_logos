import React, { useState } from 'react';
import type { Book, GoalPlan } from '../../types/book';
import { useVolumePrefsStore } from '../../stores/useVolumePrefsStore';
import { formatCounterValue, type CounterFormat } from '../../utils/volumeCounters';
import { dailyProgress, writingStreak } from '../../utils/dailyProgress';
import { goalModeLabel, goalScopeChars, goalSummary, type GoalSummary } from '../../utils/writingGoals';
import { Button } from '../ui/button';
import { CALENDAR } from '../icons/semantics';
import { CalendarGoalsDialog } from './CalendarGoalsDialog';

function volumeText(chars: number, format: CounterFormat): string {
  return formatCounterValue({ words: Math.round(chars / 6.2), chars }, format);
}

function goalText(summary: GoalSummary, format: CounterFormat): string {
  if (summary.mode === 'daily') {
    return `План: ${volumeText(summary.targetChars, format)} в рабочий день · сегодня ${volumeText(summary.periodActualChars ?? 0, format)} из ${volumeText(summary.todayTargetChars ?? 0, format)}`;
  }
  if (summary.mode === 'weekly') {
    return `План: ${volumeText(summary.targetChars, format)} в неделю · за неделю ${volumeText(summary.periodActualChars ?? 0, format)}`;
  }
  if (summary.mode === 'deadline') {
    return `Цель: ${volumeText(summary.targetChars, format)} к ${summary.deadline ? summary.deadline.split('-').reverse().join('.') : 'дате'}`;
  }
  return `Цель: ${volumeText(summary.targetChars, format)}`;
}

function goalLine(goal: GoalPlan | undefined, summary: GoalSummary | null): string {
  if (!goal || !summary) return '';
  if (summary.mode === 'daily') return `в день · ${goalModeLabel(summary.mode)}`;
  if (summary.mode === 'weekly') return 'в неделю';
  if (summary.mode === 'deadline') return 'к дате';
  return 'общий объём';
}

/**
 * Карточка «Сегодня и цели» в «Аналитике»: сводка дневного прогресса и целей в
 * разных форматах (объём, темп, срок). Правка целей и календарь — в одном окне.
 */
export const WritingProgressCard: React.FC<{ book: Book }> = ({ book }) => {
  const primaryFormat = useVolumePrefsStore(state => state.formats[0] ?? 'authorSheets');
  const [dialogOpen, setDialogOpen] = useState(false);
  const progress = dailyProgress(book);
  const streak = writingStreak(book);
  const writingSummary = goalSummary(book, book.writingGoal);
  const publicationSummary = goalSummary(book, book.publicationGoal);

  const volumeTextFor = (chars: number) => volumeText(chars, primaryFormat);
  const deltaSign = progress.delta > 0 ? '+' : progress.delta < 0 ? '−' : '';
  const deltaText = `${deltaSign}${volumeTextFor(Math.abs(progress.delta))}`;

  return (
    <section
      data-testid="writing-progress-card"
      className="rounded-2xl border border-zinc-200/80 bg-card p-5 shadow-sm dark:border-zinc-800"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-foreground">Сегодня и цели</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Объём книги:{' '}
            <span className="font-semibold text-foreground">
              {volumeTextFor(goalScopeChars(book, book.writingGoal))}
            </span>
            {streak > 0 && (
              <> · серия {streak} {streak === 1 ? 'день' : streak >= 2 && streak <= 4 ? 'дня' : 'дней'}</>
            )}
          </p>
        </div>
        <div className="text-right">
          <div className="text-2xs uppercase tracking-wide text-muted-foreground">
            Написано сегодня
          </div>
          <div
            data-testid="daily-written-value"
            className="text-lg font-bold tabular-nums text-foreground"
          >
            {deltaText}
          </div>
          <div className="text-2xs text-muted-foreground">чистый прирост за день</div>
        </div>
      </div>

      <div className="mt-4 space-y-2 rounded-xl bg-zinc-50 p-3 text-xs dark:bg-zinc-800/40">
        {writingSummary ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {goalText(writingSummary, primaryFormat)}{' '}
                <span className="text-muted-foreground">
                  · {goalLine(book.writingGoal, writingSummary)}
                </span>
              </span>
              <span className="text-muted-foreground">
                {writingSummary.remainingChars !== null
                  ? `осталось ${volumeTextFor(writingSummary.remainingChars)} · ${writingSummary.percent ?? 0}%`
                  : `${writingSummary.percent ?? 0}%`}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${writingSummary.percent ?? 0}%` }}
              />
            </div>
            {writingSummary.mode === 'deadline' && writingSummary.deadline && (
              <p className="text-2xs text-muted-foreground">
                Рабочих дней до срока: {writingSummary.workingDaysLeft ?? 0}
                {writingSummary.todayTargetChars !== null &&
                  ` · сегодня ${volumeTextFor(writingSummary.todayTargetChars)}`}
              </p>
            )}
          </>
        ) : (
          <div className="text-muted-foreground">
            Цель книги не задана — её можно поставить в окне «Календарь и цели»: объём, темп
            или срок.
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-zinc-50 p-3 text-xs dark:bg-zinc-800/40">
        <span className="min-w-0 text-muted-foreground">
          {publicationSummary ? (
            <>
              Публикационный фрагмент:{' '}
              <span className="font-semibold text-foreground">
                {volumeTextFor(publicationSummary.currentChars)}
              </span>{' '}
              из {volumeTextFor(publicationSummary.targetChars)}
              {publicationSummary.percent !== null && publicationSummary.percent >= 100 ? (
                <span className="text-success"> · цель достигнута</span>
              ) : publicationSummary.remainingChars !== null ? (
                <span>
                  {' '}
                  · осталось {volumeTextFor(publicationSummary.remainingChars)}
                </span>
              ) : (
                <span> · {publicationSummary.percent ?? 0}%</span>
              )}
              {book.publicationGoal?.mode && book.publicationGoal.mode !== 'total' && (
                <span> · {goalModeLabel(book.publicationGoal.mode)}</span>
              )}
              {book.publicationGoal?.chapterIds?.length ? (
                <span> · выбранные главы</span>
              ) : null}
            </>
          ) : (
            'Публикационная цель не задана — это необязательно.'
          )}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setDialogOpen(true)}
          data-testid="open-calendar-goals"
          className="h-8 shrink-0 gap-1.5 rounded-lg text-2xs"
        >
          <CALENDAR className="h-3.5 w-3.5 text-primary" /> Календарь и цели…
        </Button>
      </div>

      <CalendarGoalsDialog open={dialogOpen} onOpenChange={setDialogOpen} />
    </section>
  );
};
