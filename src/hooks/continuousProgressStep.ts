/**
 * Обновление прогресса «какой этап идёт» — один расчёт на чипс и монитор.
 *
 * Номер этапа считает прогон, а не интерфейс: «этап 2 из 3» — факт прогона, и
 * все места показа (чип верхней строки, полоса этапов главы, подпись монитора)
 * должны получать одно и то же число. Поэтому расчёт живёт здесь, а не в
 * разметке, и проверяется тестом вместе с таймлайном.
 */
import type { GenerationChannel } from '../types/book';
import type { PipelineStage } from '../types/pipeline';
import type { RunTimelineChapter } from './continuousRunTimeline';
import type { ContinuousProgress } from './useContinuousGeneration';

interface StepProgressPatchArgs {
  /** Глава, внутри которой идёт этап. */
  chapterNumber: number;
  stage: PipelineStage;
  /** Номер этапа (1-based); 0 — позиция не нашлась (свой агент вне списка). */
  stepIndex: number;
  /** Сколько этапов в главе. */
  stepTotal: number;
  timeline: RunTimelineChapter[];
  channel: GenerationChannel;
  /** Момент старта прогона — нужен только при первом заполнении прогресса. */
  startedAt: number;
}

interface ChapterProgressReporterArgs {
  setProgress: (progress: ContinuousProgress) => void;
  /** Сколько этапов в главе — одинаково для всех глав прогона. */
  stepTotal: number;
  /**
   * Сколько глав в прогоне. Число живое: план финала может добавить главы, и
   * `total = 6` появляется после паузы, а не на старте.
   */
  totalChapters: number | (() => number);
  channel: GenerationChannel;
  /** Живые таймлайн и старт прогона: прогресс собирается на момент вызова. */
  timeline: () => RunTimelineChapter[];
  startedAt: () => number;
}

/**
 * Прогресс главы без активного этапа: вход в главу и её завершение.
 * Отчёт создаётся один раз на прогон — иначе каждый расчёт повторял бы
 * одинаковые поля и расходился в них.
 */
export function createChapterProgressReporter({
  setProgress,
  stepTotal,
  totalChapters,
  channel,
  timeline,
  startedAt,
}: ChapterProgressReporterArgs): (
  chapterNumber: number,
  chapterIndex: number,
  completedChapters: number
) => void {
  return (chapterNumber, chapterIndex, completedChapters) => {
    setProgress({
      chapterNumber,
      chapterIndex,
      step: null,
      stepLabel: null,
      stepIndex: 0,
      stepTotal,
      completedChapters,
      totalChapters: typeof totalChapters === 'function' ? totalChapters() : totalChapters,
      channel,
      timeline: timeline(),
      startedAt: startedAt(),
    });
  };
}

/** Прогресс с активным этапом: первый вызов создаёт его, следующие — обновляют. */
export function stepProgress(
  prev: ContinuousProgress | null,
  args: StepProgressPatchArgs
): ContinuousProgress {
  const stepIndex = args.stepIndex > 0 ? args.stepIndex : prev?.stepIndex ?? 0;
  const base = {
    step: args.stage.id,
    stepLabel: args.stage.label,
    stepIndex,
    stepTotal: args.stepTotal,
    timeline: args.timeline,
  };
  if (prev) return { ...prev, ...base };
  return {
    chapterNumber: args.chapterNumber,
    chapterIndex: 0,
    ...base,
    completedChapters: 0,
    totalChapters: 0,
    channel: args.channel,
    startedAt: args.startedAt,
  };
}
