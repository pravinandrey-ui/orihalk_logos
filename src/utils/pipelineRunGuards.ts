/**
 * Мелкие чистые стражи непрерывного прогона.
 *
 * Вынесены из `useContinuousGeneration`: хук держит состояние и побочные
 * эффекты, а проверки «какой этап мира брать» и «есть ли чем обслуживать
 * Библию» — обычные функции, их удобно тестировать отдельно.
 */

import { PipelineStage } from '../types/pipeline';

/**
 * Этап «Мир», который нужно повторить после ревизии: только включённый.
 * `undefined` — мир в этом пайплайне не настроен, повторять нечего.
 */
export function pickWorldStage(stages: PipelineStage[]): PipelineStage | undefined {
  return stages.find(stage => stage.kind === 'world' && stage.enabled);
}

/**
 * Обслуживает ли пайплайн Библию: есть ли включённый этап «Мир».
 * Под бесплатным пресетом без мира скрытые вызовы API недопустимы — вместо
 * них пользователь видит честный статус прогона.
 */
export function hasWorldStage(stages: PipelineStage[]): boolean {
  return !!pickWorldStage(stages);
}

/** Статус прогона, когда Библию не обслуживает ни один этап. */
export const BIBLE_NOT_UPDATED_MESSAGE =
  'Библия не обновляется: этап «Мир» отключён в пайплайне.';
