import { test, expect } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';

/**
 * Поиск по книге: меню «…» → диалог, совпадения из разных глав и переход.
 */
test('ищет по всем главам и открывает совпадение', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    id: 'e2e-search-book',
    title: 'Книга поиска',
    genre: 'Мистический детектив',
    synopsis: 'Тест поиска по книге.',
    chapters: [
      {
        id: 'search-ch-1',
        number: 1,
        title: 'Глава 1: Маяк',
        plan: 'План.',
        content: 'Свет маяка дрожал на воде.',
      },
      {
        id: 'search-ch-2',
        number: 2,
        title: 'Глава 2: Ночь',
        plan: 'План.',
        content: 'Потом маяк погас.',
      },
    ],
  });

  await gotoApp(page);
  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-book-search').click();

  const dialog = page.getByTestId('book-search-dialog');
  await expect(dialog).toBeVisible();
  const input = dialog.getByLabel('Поиск по книге');
  await input.fill('маяк');

  const results = page.getByTestId('book-search-results');
  await expect(results).toBeVisible();
  await expect(results.getByText(/Глава 1/)).toBeVisible();
  await expect(results.getByText(/Глава 2/)).toBeVisible();

  // Замена по книге: подтверждение, запись и один шаг «Отменить».
  await page.getByTestId('book-replace-input').fill('свет');
  await page.getByTestId('book-replace-apply').click();
  await expect(page.getByText('Заменить по всей книге?')).toBeVisible();
  await page.getByRole('button', { name: 'Заменить', exact: true }).click();
  await expect(page.getByText(/Заменено совпадений:/)).toBeVisible();
  await expect(page.getByText('Свет света дрожал на воде.')).toBeVisible();
  await page.getByRole('button', { name: 'Отменить', exact: true }).click();
  await expect(page.getByText('Свет маяка дрожал на воде.')).toBeVisible();
});
