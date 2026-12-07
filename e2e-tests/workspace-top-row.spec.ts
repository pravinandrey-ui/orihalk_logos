import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Верхняя строка рабочей зоны — на всю ширину окна.
 *
 * Портал `WorkspaceTopRow` поднимает `ActionBar` в слот страницы, который стоит
 * **над** тремя колонками. Отсюда два следствия, которые здесь и проверяются:
 *
 *  - ширина строки равна ширине окна и не зависит от того, открыт ли раздел справа
 *    (раньше открытие забирало 288px и канал уезжал влево);
 *  - правый край строки — это правый край экрана, а не край центральной колонки.
 *
 * Другая половина правила — шапки колонок ниже строки — живёт в
 * `workspace-chrome.spec.ts`: там же измеряется общая линия с шапкой дерева глав.
 */

const BOOK: BookFixture = {
  id: 'top-row-book',
  title: 'Ширина окна',
  genre: 'Проза',
  synopsis: 'Книга для проверки ширины строки действий.',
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

test('на 1440 строка действий доходит до правого края окна и не смещается', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const bar = await boxOf(page, 'action-bar');
  const menu = await boxOf(page, 'action-bar-menu');
  expect(Math.round(bar.x)).toBe(0);
  expect(Math.round(bar.x + bar.width)).toBe(1440);
  // «…» — последний контрол строки: он тоже стоит у кромки, а не в 288px от неё.
  expect(Math.round(menu.x + menu.width)).toBeLessThanOrEqual(1440);
  expect(menu.x + menu.width).toBeGreaterThan(1440 - 80);

  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-section-column')).toBeVisible();

  const opened = await boxOf(page, 'action-bar');
  expect(Math.round(opened.x)).toBe(Math.round(bar.x));
  expect(Math.round(opened.width)).toBe(Math.round(bar.width));
  const menuOpened = await boxOf(page, 'action-bar-menu');
  expect(Math.round(menuOpened.x + menuOpened.width)).toBe(Math.round(menu.x + menu.width));
});

test('на 1024 правая колонка — лист, а строка по-прежнему во всю ширину', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Колонки контекста нет: раздел открывается листом поверх рабочей зоны.
  await expect(page.getByTestId('context-column')).toHaveCount(0);

  const bar = await boxOf(page, 'action-bar');
  expect(Math.round(bar.x)).toBe(0);
  expect(Math.round(bar.x + bar.width)).toBe(1024);

  await page.getByTestId('header-context').click();
  const sheet = page.getByRole('dialog', { name: 'Контекст главы' });
  await expect(sheet).toBeVisible();

  // Лист не отбирает ширину у строки: она остаётся во всю ширину окна.
  const stillOpen = await boxOf(page, 'action-bar');
  expect(Math.round(stillOpen.width)).toBe(Math.round(bar.width));
});
