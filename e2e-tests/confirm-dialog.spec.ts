import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Подтверждения разрушающих действий идут через один каркас
 * (`ConfirmDialogHost`) — нативного `confirm()` в приложении нет.
 *
 * Проверяем обе ветки на самом частом действии: удаление главы. «Отмена»
 * оставляет главу на месте, подтверждение удаляет её.
 */

const BOOK: BookFixture = {
  id: 'confirm-dialog-book',
  title: 'Две главы',
  genre: 'Проза',
  synopsis: 'Книга для проверки общего диалога подтверждения.',
  chapters: [
    { id: 'confirm-ch-1', number: 1, title: 'Прилив', content: 'Море молчало всю ночь.' },
    { id: 'confirm-ch-2', number: 2, title: 'Отлив', content: 'Утром вода ушла.' },
  ],
};

test('удаление главы спрашивает подтверждение в общем диалоге', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const tree = page.getByTestId('chapter-tree');
  await expect(tree.getByText('Отлив')).toBeVisible();

  // Кнопка удаления появляется при наведении на строку главы.
  const deleteButtons = tree.getByRole('button', { name: 'Удалить главу' });
  await tree.getByText('Отлив').hover();
  await deleteButtons.last().click();

  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Удалить главу „Отлив“?');

  // «Отмена» ничего не удаляет.
  await dialog.getByTestId('confirm-dialog-cancel').click();
  await expect(dialog).toHaveCount(0);
  await expect(tree.getByText('Отлив')).toBeVisible();

  await tree.getByText('Отлив').hover();
  await deleteButtons.last().click();
  await page.getByTestId('confirm-dialog-accept').click();

  await expect(dialog).toHaveCount(0);
  await expect(tree.getByText('Отлив')).toHaveCount(0);
});
