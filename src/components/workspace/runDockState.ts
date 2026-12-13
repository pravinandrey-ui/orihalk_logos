/**
 * Подпись и тон полосы прогона.
 *
 * Полоса отвечает одним словом на вопрос «что сейчас»: пауза требует решения,
 * идёт прогон, случилась ошибка или прогон просто остановлен. Ошибка важнее
 * нейтрального итога: «Прогон остановлен» скрывало бы причину, ради которой
 * автор и откроет журнал.
 */
export type RunDockTone = 'neutral' | 'warning' | 'danger';

export interface RunDockStateInput {
  /** Подпись паузы: она требует решения и важнее прогресса. */
  pauseLabel: string | null;
  isRunning: boolean;
  isStopping: boolean;
  chapterIndex?: number | null;
  totalChapters?: number | null;
  stepLabel?: string | null;
  statusMessage?: string | null;
  /** Ошибка прогона: показывается вместо нейтрального «остановлен». */
  error?: string | null;
  /** Сколько глав уже обработано — для итоговой строки без статуса. */
  doneChapters: number;
}

export interface RunDockState {
  label: string;
  tone: RunDockTone;
}

export function resolveRunDockState(input: RunDockStateInput): RunDockState {
  if (input.isRunning) {
    if (input.pauseLabel) return { label: input.pauseLabel, tone: 'warning' };
    const where = `глава ${input.chapterIndex ?? '—'}/${input.totalChapters ?? '—'}`;
    return {
      label: input.isStopping
        ? 'Останавливаюсь…'
        : `Прогон · ${where}${input.stepLabel ? ` · ${input.stepLabel}` : ''}`,
      tone: 'neutral',
    };
  }

  if (input.error) return { label: input.error, tone: 'danger' };
  // Пауза без идущего прогона тоже требует решения (прогон жив, пока ждёт его).
  if (input.pauseLabel) return { label: input.pauseLabel, tone: 'warning' };
  return {
    label: input.statusMessage ?? `Прогон остановлен · обработано глав: ${input.doneChapters}`,
    tone: 'neutral',
  };
}
