import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Глобальные хоткеи не работают поверх открытого диалога.
 *
 * Ctrl+F и Ctrl+K слушают окно, поэтому без стража они открывали бы панель
 * поиска и палитру «за» модалом: панель невидима, но забирает фокус. После
 * закрытия диалога те же клавиши обязаны работать как раньше.
 */

const BOOK: BookFixture = {
  id: 'global-hotkeys-book',
  title: 'Хоткеи',
  genre: 'Проза',
  synopsis: 'Книга для проверки глобальных горячих клавиш поверх диалога.',
  chapters: [{ id: 'hotkeys-ch-1', number: 1, title: 'Пролог', content: 'Тихий вечер.' }],
};

test('Ctrl+F и Ctrl+K не открывают панели за диалогом', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  await page.keyboard.press('ControlOrMeta+f');
  await expect(page.getByTestId('editor-search')).toHaveCount(0);

  await page.keyboard.press('Control+k');
  await expect(page.getByPlaceholder(/Поиск глав, агентов/)).toHaveCount(0);

  // Диалог закрыт — глобальные клавиши снова действуют.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await page.keyboard.press('ControlOrMeta+f');
  await expect(page.getByTestId('editor-search')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('editor-search')).toHaveCount(0);

  await page.keyboard.press('Control+k');
  await expect(page.getByPlaceholder(/Поиск глав, агентов/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByPlaceholder(/Поиск глав, агентов/)).toHaveCount(0);
});
