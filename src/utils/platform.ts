/**
 * Платформа запуска: браузер (вкладка, установленная PWA или локальный запуск
 * через `launcher/orichalc.mjs`).
 *
 * Десктопной оболочки больше нет: exe-сборка и Tauri updater сняты, поэтому
 * различать «веб» и «десктоп» нечем и незачем. Приложение одно — веб,
 * установленное из браузера или поднятое локальным сервером на `localhost`.
 *
 * Отсюда берут решение каналы, которые в WebView были недоступны: регистрация
 * service worker'а (только production-сборка, https или localhost).
 */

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
