import { canRegisterServiceWorker } from '../platform';

/**
 * Веб-канал обновления: service worker.
 *
 * Браузер сам решает, когда забрать новый `sw.js` (он отдаётся с
 * `Cache-Control: max-age=0`), устанавливает его и держит в состоянии
 * `waiting`. Применение — **осознанное действие автора**: `skip-waiting` +
 * перезагрузка. Так обновление не выдёргивает страницу посреди прогона этапа.
 *
 * Регистрация только там, где воркер вообще имеет смысл: production-сборка и
 * https/localhost (`localhost:32103` от локального лаунчера — безопасный origin).
 */

type Listener = () => void;

const listeners = new Set<Listener>();
const channelListeners = new Set<Listener>();
let waitingWorker: ServiceWorker | null = null;
let reloadPending = false;
let registrationFailed = false;

/** Регистрация service worker'а не удалась — это свойство сборки, не сбой книги. */
export function isWebChannelRegistrationFailed(): boolean {
  return registrationFailed;
}

/** Подписка на отказ регистрации: карточка обновлений не обещает фон. */
export function subscribeWebChannel(listener: Listener): () => void {
  channelListeners.add(listener);
  return () => {
    channelListeners.delete(listener);
  };
}

function markRegistrationFailed(): void {
  if (registrationFailed) return;
  registrationFailed = true;
  for (const listener of [...channelListeners]) listener();
}

/** Готова ли к применению новая версия (есть ожидающий воркер). */
export function isWebUpdateReady(): boolean {
  return waitingWorker !== null;
}

/** Подписка на появление ожидающего воркера — стор показывает «Обновить». */
export function subscribeWebUpdate(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function markWaiting(worker: ServiceWorker | null): void {
  if (!worker || waitingWorker === worker) return;
  waitingWorker = worker;
  for (const listener of [...listeners]) listener();
}

/** Регистрирует `sw.js`. Ошибка регистрации не ломает приложение — только журнал. */
export async function registerWebChannel(): Promise<void> {
  if (!canRegisterServiceWorker()) return;
  try {
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    // `register` может вернуть `undefined` (воркер заблокирован/подменён средой,
    // например Playwright с `serviceWorkers: 'block'`): без защиты следующая
    // строка падает на `registration.waiting`.
    if (!registration) {
      // Браузер/среда заблокировала регистрацию, не бросив ошибку. Это не
      // ошибка приложения: молча помечаем канал недоступным и не засоряем
      // журнал/консоль (в Playwright service worker заблокирован намеренно).
      markRegistrationFailed();
      return;
    }

    // Новая версия уже ждала с прошлой загрузки страницы.
    if (registration.waiting) markWaiting(registration.waiting);

    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        // `installed` без активного контроллера — первая установка, не обновление.
        if (installing.state !== 'installed') return;
        if (!navigator.serviceWorker.controller) return;
        markWaiting(registration.waiting ?? installing);
      });
    });
  } catch {
    // Отказ регистрации — ожидаемое состояние части сборок; см. выше.
    markRegistrationFailed();
  }
}

/**
 * Применяет ожидающее обновление: просит воркер активироваться и перезагружает
 * страницу на событии `controllerchange` (одна перезагрузка, без гонки).
 *
 * @returns `false`, если ждать нечего: тогда карточка предлагает скачать сборку.
 */
export function applyWebUpdate(): boolean {
  const worker = waitingWorker;
  if (!worker) return false;
  if (!reloadPending) {
    reloadPending = true;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      window.location.reload();
    });
  }
  worker.postMessage({ type: 'skip-waiting' });
  return true;
}
