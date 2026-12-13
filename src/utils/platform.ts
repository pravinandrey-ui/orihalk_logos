/**
 * Платформа запуска: браузер (вкладка, установленная PWA или локальный запуск
 * через `launcher/orichalc.mjs`).
 *
 * Оболочка — Electron (`desktop/`), но окно открывает тот же локальный сервер,
 * что и лаунчер, поэтому веб-слою важно различать не «веб/десктоп», а origin:
 * service worker возможен только в production-сборке на https или localhost.
 * Признак настольного запуска (`window.orihalkDesktop`) читают встроенный чат и
 * карточки обновления/установки: в Electron канал обновления — меню приложения
 * и страница релиза, а не service worker.
 */

/** Приложение открыто в настольной оболочке, а не в браузере. */
export function isDesktopRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as Window & { orihalkDesktop?: unknown }).orihalkDesktop);
}

/**
 * Доступен ли service worker: только production-сборка и только по https
 * (localhost считается безопасным origin).
 */
export function canRegisterServiceWorker(): boolean {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return false;
  if (!import.meta.env.PROD) return false;
  const { protocol, hostname } = window.location;
  return protocol === 'https:' || hostname === 'localhost' || hostname === '127.0.0.1';
}
