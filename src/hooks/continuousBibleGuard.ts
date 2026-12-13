/**
 * Предполётная актуализация Библии перед новой главой непрерывного прогона.
 *
 * Вынесено из `useContinuousGeneration`: проверка нетривиальна (канал «Мира»
 * важнее канала прогона) и заслуживает отдельного имени и отдельного теста.
 */

import { GenerationChannel } from '../types/book';
import { useBookStore } from '../stores/useBookStore';
import {
  isAssistantOnlyPipeline,
  resolveEffectivePipeline,
  resolveRunStages,
  resolveWorldChannel,
} from '../utils/pipelineResolve';
import { hasWorldStage } from '../utils/pipelineRunGuards';
import { computeBibleFreshness } from './useBibleFreshness';
import { actualizeBible } from '../utils/bibleActualization';
import { reportError } from '../utils/errorReporter';

const ABORT_MARKERS = ['прерван', 'отменен', 'отменён', 'aborted'];

/** Прерван ли запрос пользователем: такие ошибки не «проглатываем». */
export function isAbortError(message?: string): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return ABORT_MARKERS.some(marker => lower.includes(marker));
}

/**
 * Перед созданием новой главы убеждаемся, что Библия актуальна. Проверка
 * дешёвая: Хранитель мира вызывается только когда Библия действительно
 * отстала (например, этап «Мир» отсутствует в пайплайне, а главы уже написаны).
 *
 * API не дёргаем в двух случаях: канал прогона — «Внешний чат» (этап открывается
 * вручную) и канал этапа «Мир» — «Внешний чат». Второе решает сам этап, а не
 * прогон: иначе при `channel: 'pipeline'` и бесплатном «Мире» служебный вызов
 * Хранителя мира тратил бы ключ API в самом важном месте.
 */
export async function ensureBibleActualizedForRun(
  runChannel: GenerationChannel,
  onWorldMissing: () => void,
  manualChannel?: GenerationChannel | null,
  onError?: (message: string) => void
): Promise<void> {
  // Сегмент сессии «Чат» — тоже «внешний»: скрытого вызова API в нём нет.
  if (runChannel === 'external' || manualChannel === 'external') return;
  const book = useBookStore.getState().currentBook;
  if (!book) return;
  // Контур «Я пишу сам»: непрерывного прогона нет вовсе, значит и предполётной
  // актуализации Библии не к чему пристёгиваться — скрытого вызова API нет.
  if (isAssistantOnlyPipeline(resolveEffectivePipeline(book).stages)) return;
  if (resolveWorldChannel(book, manualChannel) === 'external') return;
  // Мир отключён — Библию не обслуживает ни один этап: скрытых вызовов API
  // нет, пользователь видит честный статус.
  if (!hasWorldStage(resolveRunStages(book))) {
    onWorldMissing();
    return;
  }
  if (!computeBibleFreshness(book).isStale) return;
  try {
    await actualizeBible(book);
  } catch (error) {
    if (isAbortError((error as { message?: string })?.message)) throw error;
    // Сбой обновления Библии не должен ронять написание глав, но и молчать
    // нельзя: прогон продолжается по устаревшему канону. Пишем в журнал и
    // показываем предупреждение в мониторе — автор решает, продолжать ли.
    const message =
      'Библия не обновилась перед главой — прогон продолжается по устаревшему канону. Проверьте «Мир» и журнал.';
    onError?.(message);
    reportError(error, 'continuous:world-presence', { silent: true });
  }
}
