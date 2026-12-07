import { expect, test } from './fixtures/app';
import { gotoApp } from './fixtures/book';

/**
 * Смоук-загрузка приложения.
 *
 * Заменяет прежний «диагностический» спек, который падал **всегда**
 * (`expect(...).toBe('НЕТ_ОШИБОК')`) и держал панель тестов красной. Здесь
 * проверяется то, что действительно должно быть верно: приложение поднимается
 * до конца (заставка исчезает), новый запуск открывает список книг и за загрузку
 * не возникло ни одного необработанного исключения.
 *
 * Консольные `error` проверяются точечно: сетевые `Failed to load resource`
 * ожидаемы (в dev-режиме нет `/api/*`) и в счёт не идут.
 */

test('загружается без необработанных ошибок', async ({ page }) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];

  page.on('pageerror', error => {
    pageErrors.push(`${error.name}: ${error.message}`);
  });
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (text.includes('Failed to load resource')) return;
    consoleErrors.push(text);
  });

  await gotoApp(page);

  // Каркас собрался: шапка на месте, заставка ушла.
  await expect(page.getByRole('navigation')).toBeVisible();
  await expect(page.getByTestId('boot-splash')).toHaveCount(0);

  // Новый запуск приложения начинается со списка книг: сессии вкладки нет, книга
  // не открывается сама и глава не выбирается (`utils/workspaceSession.ts`).
  await expect(page.getByRole('heading', { name: 'Мои книги и рассказы' })).toBeVisible();
  await expect(page.getByTestId('action-bar')).toHaveCount(0);

  expect(pageErrors, `необработанные исключения: ${pageErrors.join(' | ')}`).toEqual([]);
  expect(consoleErrors, `ошибки в консоли: ${consoleErrors.join(' | ')}`).toEqual([]);
});
