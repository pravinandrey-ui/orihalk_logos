import { expect, test } from './fixtures/app';
import { gotoApp, registerStorageCleanup } from './fixtures/book';
import { STORAGE_KEYS } from '../src/utils/storageKeys';

/**
 * «Журнал ошибок» — витрина единого стока `utils/errorReporter.ts`.
 *
 * Журнал переехал из диалога в «Проектах» в раздел «Настройки»: это состояние
 * приложения, а не проекта. Проверяем поток целиком — запись лежит в
 * `sessionStorage`, модуль репортёра поднимает её в память при загрузке, панель
 * в «Настройках» выводит код, место и текст, а точка на вкладке показывает, что
 * записи есть. Ссылки из «Книг» больше нет — журнал ищут в «Настройках».
 */
test('показывает сохранённые ошибки в Настройках', async ({ page }) => {
  await page.addInitScript(
    ([key, at]) => {
      window.sessionStorage.setItem(
        key as string,
        JSON.stringify([
          {
            id: 'e2e-log-1',
            at: at as number,
            code: 'network',
            message: 'Не удалось связаться с провайдером',
            scope: 'window.unhandledrejection',
          },
        ])
      );
    },
    [STORAGE_KEYS.errorLog, Date.now()] as [string, number]
  );
  // Журнал живёт в sessionStorage — убираем его за собой после теста.
  registerStorageCleanup({ sessionKeys: [STORAGE_KEYS.errorLog] });

  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoApp(page);

  // Точка на вкладке — дешёвый индикатор, что в журнале есть записи. Ряд вкладок
  // рендерится дважды (десктоп + мобильная полоса), поэтому сначала полоса.
  const desktopNav = page.getByTestId('app-nav-desktop');
  await expect(desktopNav.getByTestId('settings-tab-error-dot')).toBeVisible();

  // Имя вкладки включает подпись точки («Настройки в журнале ошибок 1»), так что
  // кликаем по стабильному testid, а не по тексту.
  await desktopNav.getByTestId('app-tab-settings').click();
  // Журнал живёт в своём разделе «Настройки → Журнал ошибок», а не на стартовой
  // секции «Интерфейс» — открываем его явно.
  await page.getByTestId('settings-nav-errors').click();

  const panel = page.getByTestId('error-log-panel');
  await expect(panel.getByTestId('error-log-list')).toBeVisible();
  await expect(panel).toContainText('Не удалось связаться с провайдером');
  await expect(panel).toContainText('window.unhandledrejection');
});
