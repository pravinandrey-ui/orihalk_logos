import React, { useEffect, useRef } from 'react';
import { Loader2, Maximize2, Play, ScrollText, Square, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { RunProgressRing } from './RunProgressRing';
import type { RunTab } from './RunMonitorContent';
import { describeRunPause } from '../../utils/runTitle';
import { resolveRunPauseAction } from './runPauseAction';
import {
  crossedTokenThreshold,
  describeTokens,
  formatTokenThreshold,
  resolveWarnTokens,
  tokenLevel,
} from '../../utils/runTokens';
import { getRunPrefs, setRunPref } from '../../utils/uiPrefs';
import { showActionToast } from '../../utils/toast';
import { useRunSpentTokens } from '../../hooks/useRunTokenLimit';
import type { ContinuousGenerationController } from '../../hooks/useContinuousGeneration';
import { RUN_DOCK_ROW } from './workspaceChrome';
import { resolveRunDockState } from './runDockState';

/**
 * Полоса прогона снизу области письма — свёрнутое состояние окна прогона.
 *
 * Ровно `h-12` и ничего больше: кольцо прогресса → состояние (пауза важнее
 * прогресса) → одно действие паузы → «Журнал» → «Продолжить»/«Закрыть» после
 * остановки → `⤢`. Раскрытия «внутри дока» больше нет: второй способ показать
 * монитор — это второй монитор, поэтому полоса целиком и кнопка `⤢` открывают
 * одно и то же окно (`ContinuousRunMonitor`).
 *
 * `data-collapsed="true"` — вход для e2e: полоса и окно это одно состояние,
 * и тест должен это видеть, а не угадывать по высоте.
 *
 * Действие паузы приходит из общего `resolveRunPauseAction`: то же действие
 * показывает HUD zen-режима. Кнопка — `primary`, а не `warning`: warning
 * остаётся за деградацией (нет ключа, порог токенов), а не за решением автора.
 */
export const RunDock: React.FC<{
  continuous: ContinuousGenerationController;
  /** Открыть окно прогона; аргумент — вкладка, на которую надо встать. */
  onOpenMonitor: (tab?: RunTab) => void;
  onOpenFinale: () => void;
  onOpenExternal: () => void;
}> = ({ continuous, onOpenMonitor, onOpenFinale, onOpenExternal }) => {
  const { isRunning, isStopping, progress, error } = continuous;

  const timeline = progress?.timeline ?? [];
  const done = timeline.filter(row => row.status === 'done').length;

  // Пауза прогона — самое важное в полосе: она требует решения. Подпись одна на
  // полосу, заголовок вкладки и браузерное уведомление (`utils/runTitle.ts`).
  const pauseLabel = describeRunPause({
    pendingCritique: continuous.pendingCritique,
    pendingQualityGate: continuous.pendingQualityGate,
    pendingChapterMeta: continuous.pendingChapterMeta,
    pendingIdeas: continuous.pendingIdeas,
    pendingPlan: continuous.pendingPlan,
    awaitingContinue: continuous.awaitingContinue,
    pendingFinale: continuous.pendingFinale,
    pendingExternalStage: continuous.pendingExternalStage,
    chapterNumber: progress?.chapterNumber ?? null,
  });
  const pauseAction = resolveRunPauseAction({
    continuous,
    onOpenMonitor: () => onOpenMonitor(),
    onOpenFinale,
    onOpenExternal,
  });

  // Подпись после остановки — из статуса прогона: «Остановлено автором · 2
  // главы обработано». Ошибка важнее нейтрального итога, а без статуса остаётся
  // счётчик обработанных глав.
  const { label, tone } = resolveRunDockState({
    pauseLabel,
    isRunning,
    isStopping,
    chapterIndex: progress?.chapterIndex,
    totalChapters: progress?.totalChapters,
    stepLabel: progress?.stepLabel,
    statusMessage: continuous.statusMessage,
    error,
    doneChapters: done,
  });

  /**
   * Новая ошибка один раз открывает монитор на «Журнале»: там её полный текст
   * и события прогона. Повтор того же текста окно не дёргает, а после
   * очистки ошибки следующая снова считается новой.
   */
  const errorRef = useRef<string | null>(error);
  useEffect(() => {
    if (!error) {
      errorRef.current = null;
      return;
    }
    if (errorRef.current === error) return;
    errorRef.current = error;
    onOpenMonitor('journal');
  }, [error, onOpenMonitor]);

  /**
   * Мягкий порог токенов: цифра в окне меняет тон, а здесь — **один** тост на
   * переход через порог. Два действия честные: поднять порог (устройство, не
   * книга) или остановить прогон. Прогон сам по мягкому порогу не встаёт —
   * решает автор.
   */
  const spentTokens = useRunSpentTokens();
  const warnTokens = resolveWarnTokens(getRunPrefs().warnTokens);
  const budget = tokenLevel(spentTokens, warnTokens);
  const budgetRef = useRef(budget);

  useEffect(() => {
    const previous = budgetRef.current;
    budgetRef.current = budget;
    if (!crossedTokenThreshold(previous, budget)) return;
    showActionToast(
      `Расход прогона ${describeTokens(spentTokens)} токенов — порог ${formatTokenThreshold(warnTokens)} достигнут`,
      {
        description: 'Прогон не остановлен: решите, продолжать ли.',
        actionLabel: 'Поднять порог',
        onAction: () =>
          setRunPref(
            'warnTokens',
            Math.max(warnTokens * 2, Math.ceil(spentTokens * 2), 1_000_000)
          ),
        cancelLabel: 'Остановить',
        onCancel: () => continuous.stop(),
      }
    );
  }, [budget, spentTokens, warnTokens, continuous]);

  return (
    <section
      data-testid="continuous-run-dock"
      data-collapsed="true"
      // Полоса — часть прогона, а не «клик снаружи»: открытие монитора с неё
      // не должно тут же закрывать его через `DismissableLayer` Radix.
      data-dialog-guard
      aria-label="Прогон книги"
      data-tone={tone}
      className={cn(
        'flex shrink-0 border-t border-zinc-200/80 bg-white/95 backdrop-blur dark:border-zinc-800/80 dark:bg-zinc-900/95',
        tone === 'warning' && 'bg-warning/10 dark:bg-warning/15',
        tone === 'danger' && 'border-danger/30 bg-danger/5 dark:border-danger/40 dark:bg-danger/10'
      )}
    >
      <div className={cn('flex w-full min-w-0 items-center gap-1 pr-2', RUN_DOCK_ROW)}>
        {/* Вся подпись — вход в окно: полоса не раскрывается на месте. */}
        <button
          type="button"
          onClick={() => onOpenMonitor()}
          aria-label="Открыть монитор прогона"
          data-testid="run-dock-strip"
          className={cn(
            'flex min-w-0 flex-1 items-center gap-2 px-3 text-left transition-colors hover:bg-primary/5 sm:px-4',
            RUN_DOCK_ROW
          )}
        >
          {/* Кольцо вместо спиннера: в полосе видно и главы, и этапы текущей главы. */}
          <RunProgressRing
            done={done}
            total={progress?.totalChapters ?? 0}
            stepIndex={progress?.stepIndex ?? 0}
            stepTotal={progress?.stepTotal ?? 0}
            size={20}
            className={isRunning ? undefined : 'opacity-60'}
          />
          <span
            data-testid="run-dock-label"
            data-tone={tone}
            className={cn(
              'min-w-0 flex-1 truncate text-2xs font-semibold',
              tone === 'warning'
                ? 'text-warning dark:text-warning'
                : tone === 'danger'
                  ? 'text-danger dark:text-danger'
                  : 'text-zinc-600 dark:text-zinc-300'
            )}
          >
            {label}
          </span>
        </button>

        {/* Одно действие паузы — главная кнопка полосы. */}
        {pauseAction && (
          <button
            type="button"
            onClick={pauseAction.onClick}
            data-testid="run-dock-pause-action"
            aria-label={pauseAction.label}
            className="flex h-8 shrink-0 items-center gap-1 rounded-lg bg-primary px-2.5 text-2xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {pauseAction.icon}
            <span className="hidden sm:inline">{pauseAction.label}</span>
          </button>
        )}

        {/* «Стоп» — единственный способ прекратить прогон из полосы. Пока идёт
            остановка, кнопка выключена: повторный клик ничего не ускорит. */}
        {isRunning && (
          <button
            type="button"
            onClick={() => continuous.stop()}
            disabled={isStopping}
            data-testid="run-dock-stop"
            aria-label="Остановить прогон"
            className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-danger/30 px-2.5 text-2xs font-semibold text-danger transition-colors hover:bg-danger/5 disabled:opacity-60 dark:border-danger/40 dark:text-danger dark:hover:bg-danger/10"
          >
            {isStopping ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Square className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">{isStopping ? 'Останавливаю…' : 'Стоп'}</span>
          </button>
        )}

        {/* «Журнал» — второй вход в то же окно, сразу на вкладке событий. */}
        <button
          type="button"
          onClick={() => onOpenMonitor('journal')}
          aria-label="Журнал прогона"
          data-testid="run-dock-journal"
          className="flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-2xs font-semibold text-muted-foreground transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
        >
          <ScrollText className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Журнал</span>
        </button>

        {/* После остановки путь назад виден всегда: «Продолжить» берёт первую
            ненаписанную главу (`resolveRunStart`), настройки — из книги. */}
        {!isRunning && !isStopping && (
          <button
            type="button"
            onClick={() => continuous.start()}
            aria-label="Продолжить прогон"
            data-testid="run-dock-resume"
            className="flex h-8 shrink-0 items-center gap-1 rounded-lg bg-primary px-2.5 text-2xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <Play className="h-3.5 w-3.5" />
            Продолжить
          </button>
        )}

        {/* После прогона сессию нужно чем-то закрыть: иначе полоса остаётся
            навсегда. Прогон — сессия, поэтому закрытие ничего не удаляет из книги.
            Во время `stopping` закрытие уже доступно: прогон не работает. */}
        {(!isRunning || isStopping) && (
          <button
            type="button"
            onClick={() => continuous.closeRun()}
            aria-label="Закрыть прогон"
            data-testid="run-dock-close"
            className="flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-2xs font-semibold text-muted-foreground transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Закрыть</span>
          </button>
        )}

        {/* Развернуть: то же, что клик по подписи, но подписанная кнопка. */}
        <button
          type="button"
          onClick={() => onOpenMonitor()}
          aria-label="Развернуть монитор прогона"
          data-testid="run-dock-expand"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </section>
  );
};
