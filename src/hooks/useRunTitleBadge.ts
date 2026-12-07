/**
 * Заголовок вкладки и бейдж приложения для установленной PWA.
 *
 * Оба канала работают **независимо от внимания**: их видно, когда вкладка
 * свёрнута. Ошибок не бросаем и ничего не логируем: в iframe-превью и без HTTPS
 * Badge API просто нет, и это нормальная деградация, а не сбой
 * (`docs/ERRORS.md`, §4 «деградации»).
 */
import { useEffect } from 'react';
import { formatRunTitle, runBadgeCount, type RunTitleInput } from '../utils/runTitle';

/** Расширение интерфейса `navigator` — есть не во всех браузерах. */
interface BadgeNavigator {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
}

function badgeApi(): BadgeNavigator | null {
  if (typeof navigator === 'undefined') return null;
  const api = navigator as Navigator & BadgeNavigator;
  return typeof api.setAppBadge === 'function' ? api : null;
}

/**
 * Ставит заголовок и бейдж по состоянию прогона и **восстанавливает** их, когда
 * прогон закончился или рабочая зона размонтировалась: подпись «Остановлен»
 * не должна жить в вкладке после перехода в другой раздел.
 */
export function useRunTitleBadge(input: RunTitleInput): void {
  const title = formatRunTitle(input);
  const badge = runBadgeCount(input);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const baseTitle = document.title;
    if (title) {
      document.title = title;
      return () => {
        document.title = baseTitle;
      };
    }
    return undefined;
  }, [title]);

  useEffect(() => {
    const api = badgeApi();
    if (!api) return;
    // Ошибки API (нет разрешения, не установлено) не интересны пользователю.
    const swallow = () => undefined;
    if (badge === null) {
      void api.clearAppBadge?.().catch(swallow);
      return;
    }
    void api.setAppBadge?.(badge).catch(swallow);
  }, [badge]);
}
