import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { seedEditorPrefs } from './fixtures/editor';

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

test('рейл `#` не сдвигает текст при раскрытии и облегает набор инструментов', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'markup', railCollapsed: true });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const rail = page.getByTestId('format-rail');
  const field = editorField(page);

  // Свёрнутый рейл — одна кнопка `#`.
  await expect(page.getByTestId('editor-format-bold')).toHaveCount(0);
  const collapsedRail = (await rail.boundingBox())!;
  const collapsedField = (await field.boundingBox())!;

  // Рамка рейла невидима в покое: виден только `#`.
  const idleBorder = await rail.evaluate(element => getComputedStyle(element).borderTopColor);
  expect(idleBorder).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);

  await page.getByTestId('format-rail-toggle').click();
  await expect(page.getByTestId('editor-format-bold')).toBeVisible();

  const expandedRail = (await rail.boundingBox())!;
  const expandedField = (await field.boundingBox())!;

  // Ширина постоянная: текст не сдвигается при раскрытии.
  expect(Math.round(expandedRail.width)).toBe(Math.round(collapsedRail.width));
  expect(Math.round(expandedField.x)).toBe(Math.round(collapsedField.x));

  // Рамка облегает набор инструментов, а не тянется на высоту колонки текста.
  expect(expandedRail.height).toBeLessThan(expandedField.height);

  // При наведении рамка проявляется — тот же тон, что у текста главы.
  await rail.hover();
  const hoverBorder = await rail.evaluate(element => getComputedStyle(element).borderTopColor);
  expect(hoverBorder).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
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
