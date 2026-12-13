import React from 'react';
import { cn } from '@/lib/utils';
import type { RunTimelineChapter } from '../../hooks/continuousRunTimeline';

/**
 * Карта прогона: главы × этапы.
 *
 * Таймлайн-список отвечает «что где стоит», но на книге в 60 глав его надо
 * листать. Карта показывает то же самое плотностью: одна строка — одна глава,
 * одна ячейка — один этап. Цвет: выполнено / пропуск / идёт / ждёт; пульс
 * только у идущего этапа.
 *
 * Окно с прокруткой — не оптимизация, а требование: карта не должна растягивать
 * док на длинной книге.
 */

function cellClass(status: RunTimelineChapter['stages'][number]['status']): string {
  switch (status) {
    case 'done':
      return 'bg-success/70';
    case 'skipped':
      return 'bg-muted-foreground/25';
    case 'failed':
      return 'bg-destructive/70';
    case 'running':
      return 'bg-primary motion-safe:animate-pulse';
    default:
      return 'bg-muted';
  }
}

export const RunHeatmap: React.FC<{
  timeline: RunTimelineChapter[];
  /** Подписи этапов общие для всех глав: порядок одинаков в прогоне. */
  stageLabels: string[];
  className?: string;
}> = ({ timeline, stageLabels, className }) => {
  if (timeline.length === 0) {
    return (
      <p data-testid="run-heatmap-empty" className="text-2xs text-muted-foreground">
        Карта появится, когда прогон начнёт главы.
      </p>
    );
  }

  return (
    <div data-testid="run-heatmap" className={cn('space-y-1', className)}>
      <div className="flex items-center gap-1 text-2xs text-muted-foreground">
        <span className="w-8 shrink-0" aria-hidden />
        <div className="flex flex-1 gap-0.5">
          {stageLabels.map((label, index) => (
            <span key={`${label}-${index}`} className="min-w-0 flex-1 truncate" title={label}>
              {label}
            </span>
          ))}
        </div>
      </div>

      <ol className="max-h-56 space-y-0.5 overflow-y-auto pr-1 scrollbar-soft">
        {timeline.map(row => (
          <li key={row.chapterNumber} className="flex items-center gap-1" data-status={row.status}>
            <span
              className={cn(
                'w-8 shrink-0 text-2xs tabular-nums',
                row.status === 'running' ? 'font-semibold text-primary' : 'text-muted-foreground'
              )}
            >
              {row.chapterNumber}
            </span>
            <div className="flex flex-1 gap-0.5">
              {row.stages.map(stage => (
                <span
                  key={stage.stageId}
                  data-testid={`run-heatmap-cell-${stage.stageId}`}
                  data-status={stage.status}
                  title={`${stage.label} · глава ${row.chapterNumber}`}
                  className={cn('h-2.5 flex-1 rounded-sm', cellClass(stage.status))}
                />
              ))}
            </div>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-2xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-success/70" aria-hidden /> выполнено
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-primary motion-safe:animate-pulse" aria-hidden /> идёт
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-muted-foreground/25" aria-hidden /> пропуск
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-destructive/70" aria-hidden /> сбой
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-muted" aria-hidden /> ждёт
        </span>
      </div>
    </div>
  );
};
