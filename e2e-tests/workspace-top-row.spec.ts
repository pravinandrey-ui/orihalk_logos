import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Шапка редакторской колонки.
 *
 * `ActionBar` — не полоса над всем окном, а шапка редактора. Слева от неё стоит
 * общая панель (`WorkspaceSidebar`: рейл + колонка), справа — только чат, если
 * он открыт. Переключение раздела внутри левой панели не меняет её ширину,
 * поэтому строка действий не сдвигается.
 */

const BOOK: BookFixture = {
  id: 'top-row-book',
  title: 'Ширина окна',
  genre: 'Проза',
  synopsis: 'Книга для проверки шапки редакторской колонки.',
  chapters: [
    {
      id: 'top-row-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Текст первой главы.',
    },
  ],
};

/** Прямоугольник элемента: тест падает с внятным текстом, если его нет. */
async function boxOf(page: Page, testId: string) {
  const box = await page.getByTestId(testId).boundingBox();
  expect(box, `${testId} должен быть виден`).not.toBeNull();
  return box!;
}

test('на 1440 строка начинается после левой панели и доходит до правого края', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const sidebar = await boxOf(page, 'workspace-sidebar');
  const bar = await boxOf(page, 'action-bar');
  const menu = await boxOf(page, 'action-bar-menu');

  expect(Math.abs(bar.x - (sidebar.x + sidebar.width))).toBeLessThanOrEqual(2);
  expect(Math.abs(bar.x + bar.width - 1440)).toBeLessThanOrEqual(2);

  // «…» — последний контрол строки: он стоит у правой кромки редактора.
  expect(Math.round(menu.x + menu.width)).toBeLessThanOrEqual(Math.round(bar.x + bar.width));
  expect(menu.x + menu.width).toBeGreaterThan(bar.x + bar.width - 80);

  // Раздел меняет содержимое левой панели, но не её ширину и не строку.
  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-section-column')).toBeVisible();

  const opened = await boxOf(page, 'action-bar');
  expect(Math.round(opened.x)).toBe(Math.round(bar.x));
  expect(Math.round(opened.width)).toBe(Math.round(bar.width));
});

test('на 1024 лист левой панели не меняет ширину строки', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Колонки нет: общая панель открывается листом.
  await expect(page.getByTestId('workspace-sidebar')).toHaveCount(0);

  const bar = await boxOf(page, 'action-bar');
  expect(Math.round(bar.x)).toBe(0);
  expect(Math.round(bar.width)).toBe(1024);

  await page.getByTestId('header-chapters').click();
  const sheet = page.getByRole('dialog', { name: 'Структура и контекст главы' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId('context-rail')).toBeVisible();

  // Лист не отбирает ширину у строки.
  const stillOpen = await boxOf(page, 'action-bar');
  expect(Math.round(stillOpen.x)).toBe(Math.round(bar.x));
  expect(Math.round(stillOpen.width)).toBe(Math.round(bar.width));
});
