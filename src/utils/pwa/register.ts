import { registerWebChannel } from '../updates/webChannel';

/**
 * Регистрация service worker'а приложения.
 *
 * Гейты живут в одном месте (`utils/platform.ts`): только веб, только
 * production-сборка, только https/localhost. В десктопе и в dev воркер не
 * регистрируется — в WebView обновления даёт Tauri updater, а в dev `sw.js`
 * вообще не генерируется (плагин работает на `apply: 'build'`).
 */
export async function registerAppServiceWorker(): Promise<void> {
  await registerWebChannel();
}
