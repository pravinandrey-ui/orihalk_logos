import React from 'react';
import { AlertTriangle, Check, Circle, Dot, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { RunTimelineChapter } from '../../hooks/continuousRunTimeline';

/**
 * Полоса этапов текущей главы: «План ✓ → Текст ● → Мир ○».
 *
 * Отвечает на вопрос, который таймлайн глав × этапов не отвечает с одного
 * взгляда: **перешли ли мы на следующий этап**. Поэтому у полосы есть подпись
 * «этап 2 из 3» (её же считает прогон — `ContinuousProgress.stepIndex`), а не
 * только подсветка: число видно и без разглядывания чипсов.
 *
 * Статусы читаются так: ✓ — выполнен (или пропущен: канон остался прежним),
 * ● — идёт сейчас (тонкая пульсация, `motion-safe`), ○ — ещё не начинали.
 * Для скринридеров переход объявляет `aria-live`-строка: визуальная пульсация
 * для них не событие.
 */
export const RunStageProgress: React.FC<{
  /** Строка текущей главы из таймлайна прогона. */
  chapter: RunTimelineChapter | null;
  /** Номер активного этапа (1-based); 0 — этап ещё не начат. */
  stepIndex: number;
  /** Сколько этапов в главе. */
  stepTotal: number;
}> = ({ chapter, stepIndex, stepTotal }) => {
  if (!chapter || chapter.stages.length === 0) return null;

  const running = chapter.stages.find(stage => stage.status === 'running') ?? null;
  const allDone = chapter.stages.every(
    stage => stage.status === 'done' || stage.status === 'skipped'
  );
  const failed = chapter.stages.filter(stage => stage.status === 'failed');

  const announcement =
    failed.length > 0
      ? `Глава ${chapter.chapterNumber}: сбой этапов ${failed.map(stage => stage.label).join(', ')}`
      : allDone
        ? `Глава ${chapter.chapterNumber}: все этапы выполнены`
        : running
          ? `Этап «${running.label}», ${stepIndex} из ${stepTotal}`
          : `Глава ${chapter.chapterNumber}: этапы ещё не начаты`;

  return (
    <section data-testid="run-stage-progress" className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
          Этапы главы {chapter.chapterNumber}
        </span>
        <span
          data-testid="run-stage-counter"
          className="text-2xs tabular-nums text-muted-foreground"
        >
          {failed.length > 0
            ? `сбой: ${failed.length}`
            : allDone
              ? 'все этапы выполнены'
              : `этап ${stepIndex} из ${stepTotal}`}
        </span>
      </div>

      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <ol className="flex min-w-0 flex-wrap items-center gap-1.5">
        {chapter.stages.map((stage, index) => {
          const done = stage.status === 'done';
          const skipped = stage.status === 'skipped';
          const failedStage = stage.status === 'failed';
          const active = stage.status === 'running';
          return (
            <li key={stage.stageId} className="flex min-w-0 items-center gap-1.5">
              {index > 0 && (
                <span aria-hidden className="text-2xs text-zinc-300 dark:text-zinc-700">
                  →
                </span>
              )}
              <span
                data-testid={`run-stage-step-${stage.stageId}`}
                data-status={stage.status}
                aria-current={active ? 'step' : undefined}
                className={cn(
                  'inline-flex min-w-0 items-center gap-1 rounded-lg border px-1.5 py-0.5 text-2xs font-medium leading-none',
                  done && 'border-success/25 bg-success/5 text-success',
                  skipped &&
                    'border-dashed border-zinc-300 text-muted-foreground dark:border-zinc-700',
                  failedStage &&
                    'border-destructive/30 bg-destructive/10 text-destructive dark:border-destructive/35',
                  active &&
                    'border-primary/40 bg-zinc-50 text-primary dark:border-primary/45 dark:bg-zinc-700/50 dark:text-primary',
                  stage.status === 'pending' &&
                    'border-zinc-200 text-muted-foreground dark:border-zinc-800'
                )}
              >
                {done ? (
                  <Check className="h-3 w-3 shrink-0" aria-hidden />
                ) : skipped ? (
                  <Minus className="h-3 w-3 shrink-0" aria-hidden />
                ) : failedStage ? (
                  <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />
                ) : active ? (
                  <Dot
                    className="h-3 w-3 shrink-0 motion-safe:animate-pulse"
                    aria-hidden
                  />
                ) : (
                  <Circle className="h-3 w-3 shrink-0" aria-hidden />
                )}
                <span className="min-w-0 truncate">{stage.label}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
};
