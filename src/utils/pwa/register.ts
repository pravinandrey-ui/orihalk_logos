import { registerWebChannel } from '../updates/webChannel';

/**
 * Регистрация service worker'а приложения.
 *
 * Гейты живут в одном месте (`utils/platform.ts`): только production-сборка,
 * только https/localhost. В Electron origin тоже localhost, поэтому воркер
 * регистрируется и там; отдельного канала обновлений у оболочки нет — меню
 * «Проверить обновления» ведёт на страницу релиза. В dev `sw.js` не
 * генерируется: плагин работает на `apply: 'build'`.
 */
export async function registerAppServiceWorker(): Promise<void> {
  await registerWebChannel();
}
