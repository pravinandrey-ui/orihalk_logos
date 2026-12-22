import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { BookFixture, gotoApp, seedBook } from './fixtures/book';

/**
 * Мастер «Импорт и экспорт»: какая вкладка активна при разных точках входа.
 * Пункты меню (меню книги и настроек в шапке и «Книги») обязаны открывать
 * «Экспорт», а горячая клавиша ⌘I / Ctrl+I — сразу «Загрузить рукопись».
 */

const BOOK: BookFixture = {
  id: 'transfer-wizard-1',
  title: 'Тихая гавань',
  genre: 'Драма',
  synopsis: 'Рыбак возвращается в город, из которого уехал.',
  chapters: [
    {
      id: 'ch-1',
      number: 1,
      title: 'Возвращение',
      content: 'Первый абзац главы.\n\nВторой абзац главы.',
    },
  ],
};

const wizard = (page: Page) => page.getByRole('dialog', { name: 'Загрузить или сохранить' });

/** Вкладка мастера: активная помечена `aria-pressed`. */
const tab = (page: Page, name: 'Сохранить в файл' | 'Загрузить рукопись') =>
  wizard(page).getByRole('button', { name, exact: true });

async function openProjects(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Книги', exact: true }).click();
  // ProjectManager подгружается ленивым чанком: дожидаемся его панели действий,
  // иначе ⌘I нажмётся раньше, чем смонтируется обработчик.
  await expect(page.getByRole('button', { name: 'Дополнительные действия' })).toBeVisible();
}

test('меню книги и настроек открывает мастер на вкладке «Сохранить в файл»', async ({ page }) => {
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Меню книги и настроек' }).click();
  await page.getByRole('menuitem', { name: 'Загрузить или сохранить…' }).click();

  await expect(wizard(page)).toBeVisible();
  await expect(tab(page, 'Сохранить в файл')).toHaveAttribute('aria-pressed', 'true');
  await expect(tab(page, 'Загрузить рукопись')).toHaveAttribute('aria-pressed', 'false');
});

test('меню «Книг» открывает мастер на вкладке «Сохранить в файл»', async ({ page }) => {
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openProjects(page);

  await page.getByRole('button', { name: 'Дополнительные действия' }).click();
  await page.getByRole('menuitem', { name: 'Загрузить или сохранить…' }).click();

  await expect(tab(page, 'Сохранить в файл')).toHaveAttribute('aria-pressed', 'true');
});

test('Ctrl+I в «Книгах» открывает мастер на вкладке «Загрузить рукопись»', async ({ page }) => {
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openProjects(page);

  await page.keyboard.press('Control+i');

  await expect(wizard(page)).toBeVisible();
  await expect(tab(page, 'Загрузить рукопись')).toHaveAttribute('aria-pressed', 'true');
});

test('вкладку «Импорт» можно выбрать вручную из мастера', async ({ page }) => {
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Меню книги и настроек' }).click();
  await page.getByRole('menuitem', { name: 'Загрузить или сохранить…' }).click();
  await tab(page, 'Загрузить рукопись').click();

  await expect(tab(page, 'Загрузить рукопись')).toHaveAttribute('aria-pressed', 'true');
  await expect(wizard(page).getByText('Перетащите JSON-файл сюда')).toBeVisible();
});

test('карточка «Сторонняя книга» на вкладке «Загрузить рукопись» открывает мастер разбора', async ({
  page,
}) => {
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Меню книги и настроек' }).click();
  await page.getByRole('menuitem', { name: 'Загрузить или сохранить…' }).click();
  await tab(page, 'Загрузить рукопись').click();
  await wizard(page).getByTestId('transfer-foreign-book').click();

  // Мастер «Импорт и экспорт» закрывается: разбор чужого текста — отдельный путь.
  await expect(wizard(page)).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Загрузить рукопись' })).toBeVisible();
});
