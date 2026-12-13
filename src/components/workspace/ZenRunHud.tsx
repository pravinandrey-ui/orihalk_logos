import React, { useEffect, useState } from 'react';
import { Square, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { RunProgressRing } from './RunProgressRing';
import { formatRunDuration } from '../../utils/runEvents';
import type { RunPauseAction } from './runPauseAction';
import type { ContinuousProgress } from '../../hooks/useContinuousGeneration';

/**
 * HUD прогона в режиме фокусировки.
 *
 * В zen-режиме док скрыт целиком — при непрерывном прогоне это слепая зона:
 * автор видит текст, но не знает, идёт ли прогон и на каком он этапе. Капсула
 * отвечает на три вопроса (глава, этап, время) и даёт одну кнопку остановки.
 *
 * Слой — `layer-activity` (60) с `pointer-events-auto` и `data-dialog-guard`:
 * без этого клик по капсуле закрывал бы открытый диалог, а сама капсула
 * оказывалась бы под ним (`utils/dialogGuard.ts`).
 */
export const ZenRunHud: React.FC<{
  progress: ContinuousProgress | null;
  isRunning: boolean;
  /** Пауза требует решения — капсула об этом говорит раньше, чем об этапе. */
  pauseLabel: string | null;
  /**
   * Действие паузы — то же, что в полосе, из общего резолвера
   * (`runPauseAction`). В фокусе полосы нет, и без этого капсула сообщала бы о
   * паузе, не давая её разрешить.
   */
  pauseAction: RunPauseAction | null;
  onStop: () => void;
  onExpand: () => void;
  /** Закрыть прогон: док в zen-режиме скрыт, поэтому выход нужен здесь. */
  onClose: () => void;
}> = ({ progress, isRunning, pauseLabel, pauseAction, onStop, onExpand, onClose }) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [isRunning]);

  if (!progress) return null;

  const elapsed = formatRunDuration(now - progress.startedAt);
  const done = progress.timeline.filter(row => row.status === 'done').length;

  return (
    <div
      data-testid="zen-run-hud"
      data-dialog-guard
      role="status"
      aria-live="polite"
      className={cn(
        'pointer-events-auto fixed bottom-5 left-1/2 z-[60] layer-activity flex -translate-x-1/2 items-center gap-2.5 rounded-full border px-3 py-1.5 shadow-lg backdrop-blur',
        pauseLabel
          ? 'border-warning/40 bg-warning/10'
          : 'border-zinc-200/70 bg-white/80 dark:border-zinc-700/70 dark:bg-zinc-900/80'
      )}
    >
      <RunProgressRing
        done={done}
        total={progress.totalChapters}
        stepIndex={progress.stepIndex}
        stepTotal={progress.stepTotal}
        size={24}
        testId="zen-run-hud-ring"
      />
      <button
        type="button"
        onClick={onExpand}
        className="min-w-0 text-left text-2xs font-semibold text-zinc-700 transition-colors hover:text-primary dark:text-zinc-200"
      >
        {pauseLabel ? (
          <span className="text-warning">{pauseLabel}</span>
        ) : (
          <>
            глава {progress.chapterIndex}/{progress.totalChapters}
            {progress.stepLabel ? <span className="text-muted-foreground"> · {progress.stepLabel}</span> : null}
            {elapsed ? <span className="text-muted-foreground"> · {elapsed}</span> : null}
          </>
        )}
      </button>
      {pauseAction && (
        <button
          type="button"
          onClick={pauseAction.onClick}
          aria-label={pauseAction.label}
          data-testid="zen-run-hud-pause-action"
          className="flex h-6 shrink-0 items-center gap-1 rounded-full bg-primary px-2 text-2xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
        >
          {pauseAction.icon}
          <span className="hidden sm:inline">{pauseAction.label}</span>
        </button>
      )}
      <button
        type="button"
        onClick={onStop}
        aria-label="Остановить прогон"
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-danger/10 hover:text-danger"
      >
        <Square className="h-3 w-3" aria-hidden />
      </button>
      {/* Когда прогон не идёт, «Стоп» бессмысленен: капсуле нужен выход. */}
      {!isRunning && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть прогон"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-zinc-200/70 hover:text-zinc-800 dark:hover:bg-zinc-700/70 dark:hover:text-zinc-100"
        >
          <X className="h-3 w-3" aria-hidden />
        </button>
      )}
    </div>
  );
};
