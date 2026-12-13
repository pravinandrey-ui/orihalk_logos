import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Нелинейный сюжет: видимый вход в граф и ветвление от главы.
 *
 * У книги без веток дерево, текст и выгрузка выглядят как раньше, а граф
 * сюжета живёт в меню «…» строки рабочей зоны.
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

/** Вход один: меню «…» строки рабочей зоны → «Граф сюжета…». */
async function openNarrativeGraph(page: Page): Promise<void> {
  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-narrative-graph').click();
}

test('граф сюжета открывает все главы', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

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
