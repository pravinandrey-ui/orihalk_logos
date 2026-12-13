/**
 * Расход прогона в токенах и жёсткий лимит.
 *
 * Расход считается по логу вызовов прогона (`useRunStore.calls`): это проекция
 * записей журнала API в пределах сессии, то есть ровно «сколько потратил этот
 * прогон», а не сумма за всё время. Число честное и переживает перезагрузку
 * страницы ровно настолько, насколько переживает сам прогон, — то есть никак.
 *
 * Один сторож лимита живёт на уровне рабочей зоны (`RunSurfaces`): полоса дока в
 * zen-режиме скрыта, и проверка не должна зависеть от того, виден ли док.
 * Останавливает прогон существующий `continuous.stop()` — второго способа
 * прекратить прогон не появляется.
 */
import { useEffect, useRef } from 'react';
import { useRunStore } from '../stores/useRunStore';
import { getRunPrefs } from '../utils/uiPrefs';
import { describeStopReason, hasHitTokenLimit } from '../utils/runTokens';

/** Сколько токенов прогон уже потратил: сумма по логу вызовов сессии. */
export function useRunSpentTokens(): number {
  return useRunStore(state => state.calls.reduce((sum, call) => sum + (call.totalTokens || 0), 0));
}

/**
 * Сторож жёсткого лимита: при пересечении `runPrefs.stopTokens` прогон
 * завершается сам, а статус объясняет числами, где он встал.
 *
 * Останавливает один раз на прогон: после `stop()` лог вызовов ещё может
 * пополниться хвостовой записью, и повторный вызов ничего не должен менять.
 */
export function useRunTokenLimit(
  continuous: { isRunning: boolean; stop: (reason?: string) => void }
): void {
  const spentTokens = useRunSpentTokens();
  const firedRef = useRef(false);

  useEffect(() => {
    if (!continuous.isRunning) {
      firedRef.current = false;
      return;
    }
    if (firedRef.current) return;

    const limit = useRunStore.getState().runTokenLimit ?? getRunPrefs().stopTokens;
    if (!hasHitTokenLimit(spentTokens, limit) || limit === null) return;

    firedRef.current = true;
    const done = useRunStore.getState().timeline.filter(row => row.status === 'done').length;
    const reason = describeStopReason(spentTokens, limit, done);
    useRunStore.getState().pushRunEvent({
      kind: 'pause',
      level: 'warning',
      text: reason,
    });
    continuous.stop(reason);
  }, [continuous, spentTokens]);
}
