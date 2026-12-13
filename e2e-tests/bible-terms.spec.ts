import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { seedEditorPrefs } from './fixtures/editor';

/**
 * Библия → вкладка «Термины».
 *
 * Словарь книги — то, что видит и модель (блок `[ТЕРМИНЫ КНИГИ]`), и читатель
 * (приложение в выгрузке). Спека проходит путь автора целиком: пустое состояние
 * → добавление термина → честный счётчик употреблений → расшифровка сноской по
 * решению автора → отметка «расшифрован в главе N» и метка в тексте главы.
 */

const BOOK: BookFixture = {
  id: 'glossary-book',
  title: 'Порт без команды',
  genre: 'Проза',
  synopsis: 'Книга для проверки словаря терминов в Библии.',
  chapters: [
    {
      id: 'glossary-ch-1',
      number: 1,
      title: 'Прибытие',
      plan: 'Корабль приходит пустым.',
      content: 'АК заседал до утра. Потом все разошлись.',
    },
  ],
};

/** Рабочая зона открывается по клику на вкладку шапки. */
async function openGlossary(page: import('@playwright/test').Page): Promise<void> {
  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-bible').click();
  await page.getByRole('tab', { name: 'Термины' }).click();
}

test('термин из словаря расшифровывается сноской и остаётся в главе', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Режим разметки: текст главы проверяем в обычном textarea, а не в WYSIWYG.
  await seedEditorPrefs(page, { mode: 'markup' });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openGlossary(page);

  // Пустое состояние объясняет, зачем словарь нужен, и ведёт к полю ввода.
  await expect(page.getByText('Словаря пока нет')).toBeVisible();
  await expect(page.getByTestId('glossary-empty-cta')).toBeVisible();

  // Добавление — одна строка: термин, расшифровка, вид.
  await page.getByTestId('glossary-new-term').fill('АК');
  await page.getByTestId('glossary-new-definition').fill('Академический комитет');
  await page.getByTestId('glossary-add').click();

  // Строка списка — термин, вид записи и счётчик; расшифровка читается в панели.
  const row = page.getByTestId('glossary-row').first();
  await expect(row).toContainText('АК');
  // Счётчик считается по тексту глав без учёта регистра и в один проход.
  await expect(row.getByTestId('glossary-usage')).toHaveText('в тексте 1 раз');

  await row.getByRole('button').first().click();
  const detail = page.getByTestId('glossary-detail');
  await expect(detail).toContainText('Академический комитет');
  await expect(detail.getByTestId('glossary-footnote-action')).toContainText('Расшифровать сноской');

  await detail.getByTestId('glossary-footnote-action').click();

  const dialog = page.getByTestId('glossary-footnote-dialog');
  await expect(dialog).toBeVisible();
  // Автор видит место вставки и текст, который уйдёт в сноску.
  await expect(dialog).toContainText('Расшифровать «АК» сноской');
  await expect(dialog).toContainText('глава 1');
  await expect(dialog).toContainText('Академический комитет');

  await page.getByTestId('glossary-footnote-insert').click();
  await expect(dialog).toBeHidden();

  // Термин помечен, вкладка остаётся на месте.
  await expect(page.getByTestId('glossary-explained')).toHaveText('расшифрован в главе 1');
  // Повторная расшифровка заблокирована: молча текст не правится.
  await expect(page.getByTestId('glossary-footnote-action')).toBeDisabled();

  // В главе появились метка и определение в конце текста.
  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-workspace').click();
  const field = page.getByPlaceholder(/Начните писать текст главы/);
  const value = await field.inputValue();
  expect(value).toContain('АК[^1]');
  expect(value).toContain('[^1]: Академический комитет');
});
