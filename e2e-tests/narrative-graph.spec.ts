import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Нелинейный сюжет: видимый вход в граф и ветвление от главы.
 *
 * У книги без веток дерево, текст и выгрузка выглядят как раньше, а граф
 * сюжета живёт в «Мир → Сюжет → Граф»; пункт меню «…» ведёт туда же.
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

/** Вход: меню «…» строки рабочей зоны → «Граф сюжета…» ведёт в «Мир → Сюжет → Граф». */
async function openNarrativeGraph(page: Page): Promise<void> {
  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-narrative-graph').click();
  await expect(page.getByTestId('story-movement-tab')).toBeVisible();
  await expect(page.getByTestId('story-view-graph')).toHaveAttribute('aria-selected', 'true');
}

test('граф сюжета открывает все главы', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openNarrativeGraph(page);

  const section = page.getByTestId('story-movement-tab');
  await expect(section).toBeVisible();
  // Число узлов равно числу глав: граф — карта книги, а не её часть.
  await expect(section.getByTestId('narrative-node')).toHaveCount(BOOK.chapters.length);

  await section.getByTestId('narrative-node').nth(1).click();
  await expect(section.getByTestId('narrative-selection')).toContainText('Развилка');
  await section.getByRole('button', { name: 'Перейти к главе' }).click();
  // «Перейти к главе» возвращает в рабочую зону, а не оставляет в «Мире».
  await expect(page.getByTestId('app-nav-desktop').getByTestId('app-tab-workspace')).toHaveAttribute(
    'aria-current',
    'page'
  );
  await expect(page.getByTestId('story-movement-tab')).toHaveCount(0);
});

test('«Вариант от этой главы» добавляет ветку в дерево', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openNarrativeGraph(page);
  const section = page.getByTestId('story-movement-tab');
  await expect(section).toBeVisible();

  await section.getByTestId('narrative-node').nth(1).click();
  await section.getByRole('button', { name: 'Вариант от этой главы' }).click();

  // Новая ветка сразу видна на графе.
  await expect(section.getByTestId('narrative-node')).toHaveCount(BOOK.chapters.length + 1);
  // И в дереве рабочей зоны: пилюля ветки и метка главы-варианта.
  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-workspace').click();
  await expect(page.getByTestId('chapter-branch-pill')).toBeVisible();
  await expect(page.getByTestId('chapter-branch-badge')).toHaveCount(1);
});
