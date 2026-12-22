/** Повторная попытка автоперезагрузки для одного и того же чанка — не чаще раза в 30 с. */
const RELOAD_GUARD_MS = 30_000;

/** Похоже ли сообщение на сбой загрузки ленивого JS-чанка. */
export function isDynamicImportError(error: unknown): boolean {
  const message =
    error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|chunkloaderror/i.test(
    message
  );
}

/**
 * Обёртка загрузчика для `React.lazy` с одной попыткой восстановления: если
 * старую вкладку оставили открытой после пересборки или обновления приложения,
 * её прежний чанк мог исчезнуть с сервера. Вместо вечного экрана ошибки
 * перезагружаем страницу один раз (защита от петли — отметка в sessionStorage),
 * а при повторном сбое отдаём ошибку границе `AppErrorBoundary`.
 */
export function retryableLazyLoader<T>(
  loader: () => Promise<T>,
  key: string
): () => Promise<T> {
  return async () => {
    try {
      return await loader();
    } catch (error) {
      if (typeof window !== 'undefined' && isDynamicImportError(error)) {
        try {
          const flag = `orihalc.lazy-reload.${key}`;
          const last = Number(window.sessionStorage.getItem(flag) ?? 0);
          if (!Number.isFinite(last) || Date.now() - last > RELOAD_GUARD_MS) {
            window.sessionStorage.setItem(flag, String(Date.now()));
            window.location.reload();
            return new Promise<T>(() => {});
          }
        } catch {
          /* sessionStorage недоступен — просто показываем ошибку */
        }
      }
      throw error;
    }
  };
}
