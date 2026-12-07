import React from 'react';
import { useRunStore } from '../../stores/useRunStore';

/**
 * Маркеры прогона в дереве глав — минимум, который не шумит.
 *
 * Дерево отвечает на вопрос «где писать дальше», поэтому в нём нужны ровно два
 * факта: **какая глава пишется сейчас** (пульс) и **какая стоит на паузе**
 * (точка `warning`). Полные статусы этапов живут в доке: дублировать карту в
 * дереве — значит спорить с ней за внимание.
 *
 * Записи нет: компонент только читает эфемерный `useRunStore`.
 */

export const RunMark: React.FC<{ chapterNumber: number }> = ({ chapterNumber }) => {
  const isRunning = useRunStore(state => state.isRunning);
  const progressChapter = useRunStore(state => state.progress?.chapterNumber ?? null);
  const pauseChapter = useRunStore(state => {
    const progress = state.progress;
    if (!progress) return null;
    // Пауза — это событие журнала с номером главы; последнее важнее.
    const lastPause = [...state.events].reverse().find(event => event.kind === 'pause');
    return lastPause?.chapterNumber ?? null;
  });

  const writing = isRunning && progressChapter === chapterNumber;
  const paused = !!pauseChapter && pauseChapter === chapterNumber;
  if (!writing && !paused) return null;

  return (
    <span
      data-testid="chapter-run-mark"
      data-state={paused ? 'pause' : 'writing'}
      aria-label={paused ? 'Глава ждёт решения' : 'Глава пишется'}
      title={paused ? 'Глава ждёт решения' : 'Глава пишется'}
      className={
        paused
          ? 'h-1.5 w-1.5 shrink-0 rounded-full bg-warning'
          : 'h-1.5 w-1.5 shrink-0 rounded-full bg-primary motion-safe:animate-pulse'
      }
    />
  );
};
