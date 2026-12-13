/**
 * Детектор тишины провайдера.
 *
 * Фаза `receiving` — значит поток уже пошёл. Если символы не прибавляются
 * дольше 45 секунд, дело не в «модель думает», а в молчащем соединении:
 * показываем инлайн-заметку с кнопкой «Прервать и повторить».
 *
 * Правило живёт в чистом `utils/runSilence.ts` (проверяется без таймеров), здесь
 * — только подписка на стор и интервал проверки. Это **не ошибка**: `aborted` не
 * пишется, прогон не падает — предупреждение.
 *
 * `RUN_SILENCE_MS` и `advanceSilence` переэкспортируются для тестов и для
 * читателей, которые искали правило рядом с хуком.
 */
import { useEffect, useRef, useState } from 'react';
import { useApiStatsStore } from '../stores/useApiStatsStore';
import { advanceSilence, RUN_SILENCE_MS, type SilenceTracker } from '../utils/runSilence';

export { advanceSilence, RUN_SILENCE_MS };
export type { SilenceTracker };

/** Как часто проверяем. В фоне интервал может растянуться — это допустимо. */
const CHECK_INTERVAL_MS = 3_000;

interface RunHeartbeat {
  /** Сколько секунд провайдер молчит; `null` — поток идёт или не начат. */
  silentSec: number | null;
  /** Сколько символов уже пришло в текущем вызове (для подписи). */
  responseChars: number;
}

export function useRunHeartbeat(active: boolean): RunHeartbeat {
  const [silentSec, setSilentSec] = useState<number | null>(null);
  const [responseChars, setResponseChars] = useState(0);
  const lastProgressRef = useRef<SilenceTracker | null>(null);

  useEffect(() => {
    if (!active) {
      lastProgressRef.current = null;
      setSilentSec(null);
      setResponseChars(0);
      return;
    }

    const check = () => {
      const request = useApiStatsStore.getState().activeRequest;
      if (!request || request.phase !== 'receiving') {
        // Не фаза получения — тишины нет по определению (идёт ожидание ответа).
        lastProgressRef.current = null;
        setSilentSec(null);
        return;
      }
      const next = advanceSilence(lastProgressRef.current, Date.now(), request.responseChars);
      lastProgressRef.current = next.tracker;
      setResponseChars(request.responseChars);
      setSilentSec(next.silentSec);
    };

    check();
    const timer = window.setInterval(check, CHECK_INTERVAL_MS);
    // Возврат фокуса — повод проверить сразу: пока вкладка спала, могла пройти
    // минута, а таймер не тикал.
    window.addEventListener('focus', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      lastProgressRef.current = null;
    };
  }, [active]);

  return { silentSec, responseChars };
}
