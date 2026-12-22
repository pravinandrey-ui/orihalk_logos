import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { seedCounterFormats, seedEditorPrefs } from './fixtures/editor';

/**
 * Разметка текста главы: панель над текстом вставляет маркеры, подсветка живёт
 * прямо в поле, а счётчик объёма маркеры не считает.
 *
 * Проверяем ровно пользовательское поведение: выделение оборачивается по клику,
 * горячая клавиша цитаты ставит `> ` в начало строки, а объём остаётся честным
 * («Он сказал *тихо*» — три слова, а не четыре).
 */

const BOOK: BookFixture = {
  id: 'editor-markup-book',
  title: 'Разметка главы',
  genre: 'Проза',
  synopsis: 'Книга для проверки авторской разметки в редакторе.',
  chapters: [{ id: 'markup-ch-1', number: 1, title: 'Пролог', plan: 'Вводная сцена.' }],
};

/** Поле текста: редактор ищет его по плейсхолдеру, как и раньше. */
function editorField(page: Page) {
  return page.getByPlaceholder(/Начните писать текст главы/);
}

test('панель форматирования оборачивает выделение и не считает маркеры объёмом', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Режим «разметка видна» и развёрнутый рейл: спека проверяет поле ввода
  // и символы марок. WYSIWYG проверяется в `editor-wysiwyg.spec.ts`.
  await seedEditorPrefs(page, { mode: 'markup', railCollapsed: false });
  await seedCounterFormats(page, ['authorSheets', 'words']);
  await seedBook(page, BOOK);
  await gotoApp(page);

  const field = editorField(page);
  await field.fill('Он сказал тихо');
  await expect(page.getByRole('toolbar', { name: 'Форматирование текста главы' })).toBeVisible();

  // Выделяем «тихо» и ставим курсив кнопкой панели.
  await field.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(10, 14));
  await page.getByTestId('editor-format-italic').click();
  await expect(field).toHaveValue('Он сказал *тихо*');

  // Маркеры не входят в объём: слов по-прежнему три.
  await expect(page.getByTestId('counter-picker')).toContainText('3 слова');

  // Каретка стоит внутри маркеров — повторный клик по кнопке снимает их.
  await page.getByTestId('editor-format-italic').click();
  await expect(field).toHaveValue('Он сказал тихо');
});

test('жирный по тексту внутри марки снимает её, а не ставит вторую', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'markup', railCollapsed: false });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const field = editorField(page);
  await field.fill('Он **жирный** текст');
  // Выделение внутри пары маркеров: символы `**` не примыкают к его краям.
  // Раньше это давало `**жир**ный**` — вложенную марку, то есть мусор.
  await field.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(5, 9));
  await page.getByTestId('editor-format-bold').click();

  await expect(field).toHaveValue('Он жирный текст');
  await expect(field).not.toHaveValue(/\*\*\*\*/);
});

test('верхняя панель форматирования видна сразу, без кнопки `#`', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'markup', railCollapsed: true });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const toolbar = page.getByTestId('format-toolbar');
  const field = editorField(page);

  // Инструменты всегда наверху: свёрнутого рейла `#` больше нет.
  await expect(toolbar).toBeVisible();
  await expect(toolbar).toHaveAttribute('data-orientation', 'top');
  await expect(page.getByTestId('editor-format-bold')).toBeVisible();
  await expect(page.getByTestId('format-rail-toggle')).toHaveCount(0);
  await expect(page.getByTestId('format-rail')).toHaveCount(0);

  const toolbarBox = await toolbar.boundingBox();
  const fieldBox = await field.boundingBox();
  expect(toolbarBox, 'панель должна быть видна').not.toBeNull();
  expect(fieldBox, 'поле должно быть видно').not.toBeNull();
  expect(toolbarBox!.y + toolbarBox!.height).toBeLessThanOrEqual(fieldBox!.y + 1);
});

test('горячие клавиши ставят цитату и системный блок', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'markup', railCollapsed: false });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const field = editorField(page);
  await field.fill('Первая строка');
  await field.press('Control+Shift+Q');
  await expect(field).toHaveValue('> Первая строка');

  // Системный блок на пустой каретке: пара `[[…]]` с курсором внутри.
  await field.fill('СИСТЕМА');
  await field.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(0, 7));
  await page.keyboard.press('Control+Shift+S');
  await expect(field).toHaveValue('[[СИСТЕМА]]');
});
