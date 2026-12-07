/**
 * Детектор тишины провайдера: чистое правило «45 секунд без прироста символов».
 *
 * Вынесено из `hooks/useRunHeartbeat.ts` отдельно по двум причинам: правило
 * проверяется юнит-тестами без React и таймеров, а сам хук остаётся тонкой
 * подпиской на `useApiStatsStore`.
 *
 * **Считаем по `Date.now()` и `responseChars`, а не по числу тиков.** Фоновые
 * вкладки душат таймеры (до одного тика в минуту), поэтому «45 пропущенных
 * тиков» дали бы ложную тревогу в свёрнутой вкладке.
 */

/** Порог тишины: 45 секунд без прироста символов. */
export const RUN_SILENCE_MS = 45_000;

/** Точка отсчёта тишины: когда последний раз изменился счётчик символов. */
export interface SilenceTracker {
  at: number;
  chars: number;
}

/**
 * Шаг детектора. Любое изменение счётчика — движение: и прирост, и сброс на
 * новом вызове (`responseChars` начинается заново). Отсутствие изменений копит
 * тишину; решение о показе принимается только по `silentSec`.
 */
export function advanceSilence(
  previous: SilenceTracker | null,
  now: number,
  chars: number
): { tracker: SilenceTracker; silentSec: number | null } {
  if (!previous || chars !== previous.chars) {
    return { tracker: { at: now, chars }, silentSec: null };
  }
  const silentMs = now - previous.at;
  return {
    tracker: previous,
    silentSec: silentMs >= RUN_SILENCE_MS ? Math.floor(silentMs / 1000) : null,
  };
}
