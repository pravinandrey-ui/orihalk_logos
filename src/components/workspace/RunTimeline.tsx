import React, { useEffect, useRef } from 'react';
import type { Book } from '../../types/book';
import type { RunStageCell, RunTimelineChapter } from '../../hooks/continuousRunTimeline';
import { cn } from '@/lib/utils';

/**
 * Таймлайн глав × этапов в мониторе прогона.
 *
 * Строка — глава, чипсы — её этапы. Прогон последовательный, поэтому «идёт»
 * всегда один чипс: он и пульсирует, и задаёт строку для автоскролла. Пропуск
 * показывается пунктиром с объяснением в `title` — пропущенный этап это не сбой.
 */

/** Подпись пропуска: одна причина на все этапы, которые её дают. */
function skipReason(stage: RunStageCell, chapterTitle: string): string {
  if (stage.status !== 'skipped') return stage.label;
  return `Пропущено: ${chapterTitle} — нечего выполнять (текст уже был или его ещё нет)`;
}

const STAGE_CHIP =
  'inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 text-2xs font-medium leading-none';

export const RunTimeline: React.FC<{
  timeline: RunTimelineChapter[];
  book: Book | null;
  activeChapterNumber: number | null;
}> = ({ timeline, book, activeChapterNumber }) => {
  const activeRef = useRef<HTMLLIElement | null>(null);

  // Автоскролл к активной строке: блок `nearest` не дёргает список, если строка
  // уже видна, и не «прыгает» при каждой смене этапа внутри одной главы.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeChapterNumber]);

  const titleOf = (chapterNumber: number) => {
    const chapter = book?.chapters.find(ch => ch.number === chapterNumber);
    return chapter?.title?.trim() || `Глава ${chapterNumber}`;
  };

  if (timeline.length === 0) {
    return <p className="text-xs text-muted-foreground">Прогон ещё не начат.</p>;
  }

  return (
    <ol data-testid="run-timeline" className="max-h-[52vh] space-y-1 overflow-y-auto pr-1 scrollbar-soft">
      {timeline.map(row => {
        const title = titleOf(row.chapterNumber);
        const active = row.chapterNumber === activeChapterNumber;
        return (
          <li
            key={row.chapterNumber}
            ref={active ? activeRef : undefined}
            data-testid="run-timeline-chapter"
            data-status={row.status}
            className={cn(
              'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl px-1.5 py-1.5 transition-colors',
              active && 'bg-primary/5'
            )}
          >
            <span
              className={cn(
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-2xs font-semibold tabular-nums',
                row.status === 'done'
                  ? 'bg-success/15 text-success'
                  : row.status === 'running'
                    ? 'bg-primary/15 text-primary'
                    : 'bg-muted text-muted-foreground'
              )}
            >
              {row.chapterNumber}
            </span>
            <span
              className={cn(
                'min-w-0 flex-1 truncate text-xs',
                active ? 'font-semibold text-foreground' : 'text-zinc-600 dark:text-zinc-300'
              )}
              title={title}
            >
              {title}
            </span>
            <span className="flex flex-wrap items-center gap-1">
              {row.stages.map(stage => (
                <span
                  key={stage.stageId}
                  data-testid={`run-stage-${stage.stageId}`}
                  data-status={stage.status}
                  aria-current={stage.status === 'running' ? 'step' : undefined}
                  title={skipReason(stage, title)}
                  className={cn(
                    STAGE_CHIP,
                    stage.status === 'done' &&
                      'border-success/20 bg-success/10 text-success dark:border-success/25',
                    stage.status === 'running' &&
                      'animate-pulse border-primary/30 bg-primary/10 text-primary dark:border-primary/35',
                    stage.status === 'skipped' &&
                      'border-dashed border-zinc-300 text-muted-foreground dark:border-zinc-700',
                    stage.status === 'failed' &&
                      'border-destructive/30 bg-destructive/10 text-destructive dark:border-destructive/35',
                    stage.status === 'pending' &&
                      'border-zinc-200 text-muted-foreground dark:border-zinc-800'
                  )}
                >
                  {stage.label}
                </span>
              ))}
            </span>
          </li>
        );
      })}
    </ol>
  );
};
