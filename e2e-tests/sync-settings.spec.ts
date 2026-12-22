import { expect, test } from './fixtures/app';
import { gotoApp, seedBooks, type BookFixture } from './fixtures/book';

const BOOKS: BookFixture[] = [
  {
    id: 'sync-book-1',
    title: 'Хроники туманного маяка',
    genre: 'Проза',
    synopsis: 'Первая книга.',
    chapters: [{ id: 'sync-ch-1', number: 1, title: 'Глава 1', content: 'Текст.' }],
  },
  {
    id: 'sync-book-2',
    title: 'Порт без команды',
    genre: 'Проза',
    synopsis: 'Вторая книга.',
    chapters: [{ id: 'sync-ch-2', number: 1, title: 'Глава 1', content: 'Текст.' }],
  },
  {
    id: 'sync-book-3',
    title: 'Соль и звёзды',
    genre: 'Проза',
    synopsis: 'Третья книга.',
    chapters: [{ id: 'sync-ch-3', number: 1, title: 'Глава 1', content: 'Текст.' }],
  },
  {
    id: 'sync-book-4',
    title: 'Тихий берег',
    genre: 'Проза',
    synopsis: 'Четвёртая книга.',
    chapters: [{ id: 'sync-ch-4', number: 1, title: 'Глава 1', content: 'Текст.' }],
  },
];

test('синхронизация: понятный статус, сводка выбора и окно с поиском книг', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBooks(page, BOOKS);
  await gotoApp(page);

  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-storage').click();
  const card = page.getByTestId('sync-settings-card');
  await expect(card).toBeVisible();
  await expect(page.getByTestId('sync-status')).not.toHaveText('Готово');
  await expect(page.getByTestId('sync-status')).toContainText(/Папка не выбрана|Готово к обмену/);

  // Длинного списка книг в карточке нет — только режим «все» и сводка.
  await expect(card.getByTestId('sync-book-list')).toHaveCount(0);
  await expect(page.getByTestId('sync-all-books')).toHaveAttribute('data-state', 'checked');
  await expect(page.getByTestId('sync-books-summary')).toContainText(
    'Синхронизируются все книги, в том числе добавленные позже (4)'
  );

  // Выбор конкретных книг — в отдельном окне с поиском и счётчиком.
  await page.getByTestId('sync-choose-books').click();
  const picker = page.getByTestId('sync-book-picker');
  await expect(picker).toBeVisible();
  await expect(page.getByTestId('sync-books-counter')).toContainText('Выбрано 4 из 4');
  await page.getByTestId('sync-books-clear').click();
  await page.getByTestId('sync-book-search').fill('Порт');
  await expect(picker.getByText('Порт без команды')).toBeVisible();
  await expect(picker.getByText('Тихий берег')).toHaveCount(0);
  await page.getByTestId('sync-book-option-sync-book-2').click();
  await expect(page.getByTestId('sync-books-counter')).toContainText('Выбрано 1 из 4');
  await page.getByTestId('sync-books-apply').click();
  await expect(page.getByTestId('sync-book-picker')).toHaveCount(0);

  // Сводка компактная: одна книга и счётчик, без полного списка.
  await expect(page.getByTestId('sync-all-books')).toHaveAttribute('data-state', 'unchecked');
  await expect(page.getByTestId('sync-books-summary')).toContainText(
    'Выбрано 1 из 4: Порт без команды'
  );
  await expect(card.getByTestId('sync-book-list')).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId('boot-splash')).toHaveCount(0, { timeout: 30_000 });
  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-storage').click();
  await expect(page.getByTestId('sync-books-summary')).toContainText(
    'Выбрано 1 из 4: Порт без команды'
  );

  // Снятие «Все книги» даёт явный пустой выбор, а не длинный список.
  await page.getByTestId('sync-choose-books').click();
  await page.getByTestId('sync-books-clear').click();
  await page.getByTestId('sync-books-apply').click();
  await expect(page.getByTestId('sync-books-summary')).toContainText('Книги не выбраны');
});
