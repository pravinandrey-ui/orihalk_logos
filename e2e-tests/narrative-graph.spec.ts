import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Нелинейный сюжет: видимый вход и его отсутствие в простом режиме.
 *
 * Главное обещание фичи — обратная совместимость: у книги без веток дерево,
 * текст и выгрузка выглядят как раньше, а граф сюжета живёт за экспертным
 * пунктом меню «…» строки рабочей зоны. Поэтому спека проверяет обе стороны: в
 * простом режиме пункта **нет** вовсе (не «серый»), в экспертном граф
 * открывается, знает все главы и умеет ответвить вариант.
 *
 * Режим переключается там же, где у автора: меню профиля → «Оформление».
 */

const BOOK: BookFixture = {
  id: 'narrative-graph-book',
  title: 'Две дороги',
  genre: 'Проза',
  synopsis: 'Книга для проверки графа сюжета.',
  chapters: [
    { id: 'ng-ch-1', number: 1, title: 'Пролог', content: 'Первый абзац.' },
    { id: 'ng-ch-2', number: 2, title: 'Развилка', content: 'Второй абзац.' },
    { id: 'ng-ch-3', number: 3, title: 'Финал', content: 'Третий абзац.' },
  ],
};

const DESKTOP = { width: 1440, height: 900 };

async function enableExpertMode(page: Page): Promise<void> {
  await page.getByTestId('header-profile-menu').click();
  await page
    .getByTestId('header-ui-mode')
    .getByRole('switch', { name: 'Экспертный режим' })
    .click();
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'expert');
}

/** Вход один: меню «…» строки рабочей зоны → «Граф сюжета…». */
async function openNarrativeGraph(page: Page): Promise<void> {
  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-narrative-graph').click();
}

test('в простом режиме нет ни графа сюжета, ни точки зрения', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await expect(page.locator('html')).toHaveAttribute('data-mode', 'simple');
  await page.getByTestId('action-bar-menu').click();
  await expect(page.getByTestId('action-bar-narrative-graph')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('chapter-pov')).toHaveCount(0);
});

test('экспертный режим открывает граф со всеми главами', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);
  await enableExpertMode(page);

  await openNarrativeGraph(page);

  const dialog = page.getByTestId('narrative-graph');
  await expect(dialog).toBeVisible();
  // Число узлов равно числу глав: граф — карта книги, а не её часть.
  await expect(dialog.getByTestId('narrative-node')).toHaveCount(BOOK.chapters.length);

  await dialog.getByTestId('narrative-node').nth(1).click();
  await expect(dialog.getByTestId('narrative-selection')).toContainText('Развилка');
  await dialog.getByRole('button', { name: 'Перейти к главе' }).click();
  await expect(dialog).toHaveCount(0);
});

test('«Вариант от этой главы» добавляет ветку в дерево', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);
  await enableExpertMode(page);

  await openNarrativeGraph(page);
  const dialog = page.getByTestId('narrative-graph');
  await expect(dialog).toBeVisible();

  await dialog.getByTestId('narrative-node').nth(1).click();
  await dialog.getByRole('button', { name: 'Вариант от этой главы' }).click();

  await expect(dialog).toHaveCount(0);
  // Группа вариантов видна в дереве: пилюля ветки и метка главы-варианта.
  await expect(page.getByTestId('chapter-branch-pill')).toBeVisible();
  await expect(page.getByTestId('chapter-branch-badge')).toHaveCount(1);
});
