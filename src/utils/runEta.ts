/**
 * Оценка остатка прогона по измеренным длительностям этапов.
 *
 * Это **оценка, а не обещание**, поэтому подпись «оценка по N этапам»
 * обязательна в интерфейсе: без неё «~18 мин до конца» читается как гарантия.
 *
 * Длительности живут в сессии (`useRunStore.stageTimings`), в книгу не пишутся и
 * в system-промпты не попадают (инвариант «никаких цифр в промпте»). Нет
 * измерений — нет оценки: медиана пустого списка — `null`, а не ноль.
 */
import { pluralize } from './pluralize';

/** Медиана длительностей: устойчивее среднего при одном медленном этапе. */
export function medianDuration(values: number[]): number | null {
  const clean = values.filter(value => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const middle = Math.floor(clean.length / 2);
  return clean.length % 2 === 1
    ? clean[middle]
    : Math.round((clean[middle - 1] + clean[middle]) / 2);
}

interface EtaInput {
  /** Измеренные длительности этапов этой сессии. */
  durations: number[];
  /** Сколько глав осталось (включая текущую, если она не закончена). */
  remainingChapters: number;
  /** Сколько этапов в главе. */
  stepTotal: number;
  /** Сколько этапов текущей главы уже пройдено — их не считаем. */
  doneSteps?: number;
}

interface EtaResult {
  /** Оценка остатка в миллисекундах, `null` — данных мало. */
  ms: number | null;
  /** По скольким этапам считалась оценка (для честной подписи). */
  sampleCount: number;
}

/** Оценка остатка: медиана × оставшиеся этапы. */
export function estimateRemainingMs(input: EtaInput): EtaResult {
  const median = medianDuration(input.durations);
  const sampleCount = input.durations.filter(value => Number.isFinite(value) && value > 0).length;
  if (median === null) return { ms: null, sampleCount: 0 };
  const remainingChapters = Math.max(0, input.remainingChapters);
  const stepTotal = Math.max(0, input.stepTotal);
  const doneSteps = Math.max(0, input.doneSteps ?? 0);
  const remainingSteps = Math.max(0, remainingChapters * stepTotal - doneSteps);
  if (remainingSteps === 0) return { ms: 0, sampleCount };
  return { ms: median * remainingSteps, sampleCount };
}

/** Подпись оценки: «~18 мин», «<1 мин», «~1 ч 05 мин». `null` — молчим. */
export function formatEta(ms: number | null): string | null {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 60_000) return '<1 мин';
  const totalMinutes = Math.round(ms / 60_000);
  if (totalMinutes < 60) return `~${totalMinutes} мин`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `~${hours} ч` : `~${hours} ч ${String(minutes).padStart(2, '0')} мин`;
}

/** Честная подпись под оценкой: «оценка по 4 этапам». */
export function etaCaption(sampleCount: number): string | null {
  if (sampleCount <= 0) return null;
  return `оценка по ${sampleCount} ${pluralize(sampleCount, ['этапу', 'этапам', 'этапам'])}`;
}
