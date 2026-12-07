import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * Кнопка «наверх» живёт **внутри** своего скролл-контейнера.
 *
 * Проверяем поведение, ради которого она так устроена: появляется после глубокой
 * прокрутки списка, возвращает к началу и не существует в рабочей зоне, где
 * прокрутку обслуживают `ScrollIndicator` и дерево глав.
 */

const BOOK: BookFixture = {
  id: 'scroll-to-top-book',
  title: 'Длинный каталог',
  genre: 'Проза',
  synopsis: 'Книга для проверки кнопки «наверх» в длинном списке.',
  chapters: [
    {
      id: 'scroll-to-top-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Первый абзац главы.',
    },
  ],
};

async function openLibrary(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enableExpertMode(page);
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Библиотека' }).click();
  // Длинный список — жанры: канонов и правок заметно больше, чем манер.
  await page.getByRole('button', { name: /^Жанры/ }).click();
  await expect(page.getByTestId('library-genres-list')).toBeVisible({ timeout: 30_000 });
}

test('длинный список возвращает к началу кнопкой «Наверх»', async ({ page }) => {
  await openLibrary(page);

  const list = page.getByTestId('library-genres-list');
  // В покое кнопки нет: она появляется только после ~800px прокрутки.
  await expect(page.getByTestId('scroll-to-top')).toHaveCount(0);

  await list.evaluate(el => {
    el.scrollTop = 1200;
  });

  const button = page.getByRole('button', { name: 'Наверх' });
  await expect(button).toBeVisible();
  // Подпись пропса говорит, к какому началу ведёт кнопка.
  await expect(button).toHaveAttribute('title', 'К началу списка');

  await button.click();
  await expect.poll(() => list.evaluate(el => el.scrollTop)).toBe(0);
  await expect(page.getByTestId('scroll-to-top')).toHaveCount(0);

  // В рабочей зоне такой кнопки нет: там прокрутку обслуживают индикатор и дерево.
  await page.getByRole('navigation').getByRole('button', { name: 'Написание', exact: true }).click();
  await expect(page.getByTestId('scroll-to-top')).toHaveCount(0);
});
