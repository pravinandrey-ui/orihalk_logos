/**
 * Фоновые браузерные уведомления — **только для решений**, не для прогресса.
 *
 * Прогресс показывает заголовок вкладки: он бесплатный и не требует разрешений.
 * Браузерное уведомление нужно там, где вкладка свёрнута и прогон ждёт автора:
 * `pendingCritique`, `pendingQualityGate`, `pendingIdeas`, `pendingFinale`,
 * `pendingExternalStage`, `awaitingContinue` — ровно те паузы, что уже есть в
 * `hooks/continuousPauses.ts`.
 *
 * Правила (все три — часть UX, а не техники):
 * 1. Разрешение спрашивается **не на старте**, а по клику на тумблер
 *    «Уведомлять, когда вкладка в фоне»: неожиданный запрос пугает.
 * 2. Отправляется только при `document.hidden` — иначе это дубль дока.
 * 3. Одно и то же уведомление — не чаще раза в 2 минуты: прогон может
 *    переоткрывать паузу, а шум не должен повторяться.
 */
import { BRAND } from './brand';

type NotifyPermission = 'granted' | 'denied' | 'default' | 'unsupported';

/** Окно антидубля одного уведомления. */
const NOTIFY_DEDUPE_MS = 2 * 60 * 1000;

interface RunBrowserNotification {
  /** Тело уведомления: одно предложение. */
  body: string;
  /** Ключ антидубля: один и тот же текст — одно уведомление. */
  tag: string;
}

/** Есть ли API и разрешены ли уведомления в принципе. */
export function browserNotifySupported(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof Notification === 'undefined') return false;
  // Без защищённого контекста браузер API есть, но молчит: тумблер не нужен.
  if (typeof window.isSecureContext === 'boolean' && !window.isSecureContext) return false;
  return true;
}

export function getNotifyPermission(): NotifyPermission {
  if (!browserNotifySupported()) return 'unsupported';
  return Notification.permission as NotifyPermission;
}

/**
 * Запросить разрешение. Вызывается **только** из обработчика тумблера.
 * Отказ запоминается браузером: второй запрос мы не делаем — тумблер гаснет с
 * пояснением (`RunNotifyToggle`).
 */
export async function requestNotifyPermission(): Promise<NotifyPermission> {
  if (!browserNotifySupported()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission as NotifyPermission;
  try {
    const result = await Notification.requestPermission();
    return result as NotifyPermission;
  } catch {
    return 'denied';
  }
}

/** Момент последней отправки по каждому ключу — антидубль в памяти сессии. */
const lastSentAt = new Map<string, number>();

/**
 * Отправить уведомление, если это уместно.
 *
 * `hidden` передаётся явно (по умолчанию `document.hidden`), чтобы правило
 * «только фоновая вкладка» проверялось без браузера.
 *
 * @returns `true`, если уведомление действительно отправлено.
 */
export function sendRunNotification(
  notification: RunBrowserNotification,
  options: { hidden?: boolean; now?: number; force?: boolean } = {}
): boolean {
  if (!browserNotifySupported()) return false;
  if (Notification.permission !== 'granted') return false;
  const hidden = options.hidden ?? (typeof document !== 'undefined' && document.hidden);
  if (!hidden && !options.force) return false;

  const now = options.now ?? Date.now();
  const previous = lastSentAt.get(notification.tag);
  if (previous !== undefined && now - previous < NOTIFY_DEDUPE_MS) return false;
  lastSentAt.set(notification.tag, now);

  try {
    new Notification(`${BRAND.name} — прогон ждёт решения`, {
      body: notification.body,
      tag: notification.tag,
      // Системный звук по умолчанию: уведомление о решении должно быть слышно.
      silent: false,
      // Прогон ждёт автора: уведомление висит, пока не будет закрыто.
      requireInteraction: true,
    });
    return true;
  } catch {
    // Часть браузеров бросает при отсутствии регистрации сервис-воркера.
    return false;
  }
}
