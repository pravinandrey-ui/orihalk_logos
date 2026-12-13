/**
 * «Событие прогона → поверхность показа».
 *
 * Одно место решает, где автор увидит факт, — как у ошибок
 * (`utils/errorReporter.ts`). Раньше это решал каждый вызов `showInfo` по месту,
 * и на одну главу могло вылететь три тоста. Правила здесь:
 *
 * 1. **Пауза — главное.** Она требует решения, поэтому её видно всегда: в доке,
 *    в заголовке вкладки, а при скрытой вкладке — браузерным уведомлением.
 * 2. **Ошибка — тост + инлайн.** Если инлайн уже показан, тост молчит
 *    (`docs/ERRORS.md`, правило `<silent>`).
 * 3. **Предупреждение — инлайн и счётчик.** Во время прогона тостов нет:
 *    «Мир без цитаты», обрыв главы и прочая мелочь копятся в доке
 *    («Предупреждения · 3») и живут в журнале событий.
 * 4. **Тишина 30 мин гасит тосты и браузер**, но не паузы: решение всё равно
 *    нужно, поэтому пауза остаётся видна в доке даже в режиме «не беспокоить».
 * 5. **Браузерное уведомление — не «ещё один тост»**, а канал для скрытой
 *    вкладки: отправляется только при `document.hidden` и только по тумблеру.
 */
import type { RunEvent } from './runEvents';

/** Приоритет поверхности: пауза побеждает ошибку, ошибка — предупреждение. */
export const RUN_NOTIFY_PRIORITY = {
  pause: 3,
  error: 2,
  warning: 1,
  info: 0,
} as const;

interface RunNotifyContext {
  /** Вкладка скрыта (`document.hidden`). */
  hidden: boolean;
  /** Тумблер «Уведомлять, когда вкладка в фоне». */
  notifyWhenHidden: boolean;
  /** Режим «Тишина 30 мин» активен. */
  muted: boolean;
  /** Ошибку уже показали инлайн — тост дублировать нельзя. */
  shownInline?: boolean;
}

/** Что показывать по одному событию. */
interface RunNotifyPlan {
  /** Тост нужен. */
  toast: boolean;
  /** Браузерное уведомление нужно (только при скрытой вкладке). */
  browser: boolean;
  /** Это пауза: её строка в доке обязательна. */
  pause: boolean;
  priority: number;
}

/** Тишина активна, если `muteUntil` в будущем. `null` — тишины нет. */
export function isQuietNow(muteUntil: number | null | undefined, now = Date.now()): boolean {
  return typeof muteUntil === 'number' && muteUntil > now;
}

/** Выбранная поверхность для события. Чистая функция — тестируется без DOM. */
export function planRunNotification(
  event: RunEvent,
  context: RunNotifyContext
): RunNotifyPlan {
  const priority = RUN_NOTIFY_PRIORITY[event.level];

  if (event.level === 'pause') {
    return {
      pause: true,
      // Пауза не молчит в доке никогда, но «не беспокоить» гасит шум снаружи.
      toast: !context.hidden && !context.muted,
      browser: context.hidden && context.notifyWhenHidden && !context.muted,
      priority,
    };
  }

  if (event.level === 'error') {
    return {
      pause: false,
      toast: !context.muted && !context.shownInline,
      browser: false,
      priority,
    };
  }

  // Предупреждения и информационные события — только журнал и счётчик в доке.
  return { pause: false, toast: false, browser: false, priority };
}

/**
 * Самое важное событие среди свежих: одно уведомление вместо очереди.
 * Пауза важнее ошибки, ошибка — предупреждения.
 */
export function selectUrgentEvent(
  events: RunEvent[],
  sinceMs?: number
): RunEvent | null {
  let best: RunEvent | null = null;
  for (const event of events) {
    if (sinceMs !== undefined && event.at < sinceMs) continue;
    if (!best || RUN_NOTIFY_PRIORITY[event.level] > RUN_NOTIFY_PRIORITY[best.level]) {
      best = event;
    }
  }
  return best;
}
