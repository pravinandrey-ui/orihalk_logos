import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { openRadixMenu } from './helpers/radixMenu';

/**
 * Копия книги с карточки списка.
 *
 * Копия — вторая книга автора, а не «заготовка»: тот же текст, Библия и стиль,
 * новое название `<Название> (копия)`. Открытая книга при этом не меняется —
 * переключение книги сбрасывает сессию правки, а копию делают «на потом».
 * Вложения (обложка, иллюстрации) живут в scope книги, поэтому копируются
 * байтами — без этого копия показала бы «файл не найден».
 */

const BOOK: BookFixture = {
  id: 'books-copy-1',
  title: 'Тихий дом',
  genre: 'Мистика',
  synopsis: 'Книга, с которой снимают копию.',
  chapters: [
    {
      id: 'books-copy-ch-1',
      number: 1,
      title: 'Пролог',
      content: 'Первый абзац главы.\n\nВторой абзац главы.',
    },
  ],
};

/** Приложение стартует в рабочей зоне — открываем список книг. */
async function openProjects(page: Page): Promise<void> {
  await gotoApp(page);
  await page.getByRole('button', { name: 'Книги', exact: true }).click();
}

/** Текст главы в любом режиме редактора: поле разметки или DOM «как в книге». */
async function readChapterText(page: Page): Promise<string> {
  return page.getByTestId('chapter-text-frame').evaluate(el => {
    const area = el.querySelector('textarea') as HTMLTextAreaElement | null;
    return area ? area.value : el.textContent || '';
  });
}

test('копия книги появляется в списке и не подменяет открытую книгу', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await openProjects(page);

  const original = page.getByTestId(`project-card-${BOOK.id}`);
  await expect(original).toBeVisible();
  // Открытая книга — та же: её карточка предлагает «Продолжить».
  await expect(original.getByRole('button', { name: /Продолжить/ })).toBeVisible();

  const menu = await openRadixMenu(page, `project-more-${BOOK.id}`);
  await menu.getByRole('menuitem', { name: /Сделать копию/ }).click();

  // Копия встаёт первой в списке и называется по той же конвенции, что и в
  // переносе рабочего пространства.
  await expect(page.getByText(/Создана копия/)).toBeVisible();
  const copyCard = page.getByTestId(/^project-card-/).filter({ hasText: 'Тихий дом (копия)' });
  await expect(copyCard).toBeVisible();
  await expect(page.getByTestId(/^project-card-/)).toHaveCount(2);

  // Открытая книга не сменилась: у исходной карточки по-прежнему «Продолжить»,
  // у копии — «Открыть» (иначе копия украла бы сессию правки).
  await expect(original.getByRole('button', { name: /Продолжить/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Открыть', exact: true })).toHaveCount(1);
});

test('в копии тот же текст главы', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await openProjects(page);

  const menu = await openRadixMenu(page, `project-more-${BOOK.id}`);
  await menu.getByRole('menuitem', { name: /Сделать копию/ }).click();
  const copyCard = page.getByTestId(/^project-card-/).filter({ hasText: 'Тихий дом (копия)' });
  await expect(copyCard).toBeVisible();

  // Копию открываем сами: создание её не открывает.
  await copyCard.getByRole('button', { name: 'Открыть', exact: true }).click();
  await expect(page.getByTestId('chapter-text-frame')).toContainText('Первый абзац главы.');
  const text = await readChapterText(page);
  expect(text).toContain('Второй абзац главы.');
});
