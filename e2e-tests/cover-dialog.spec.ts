import { expect, test } from './fixtures/app';
import { gotoApp, readRecordValue, seedBook, type BookFixture } from './fixtures/book';
import { pickMenuItem } from './helpers/radixMenu';

/**
 * Обложка книги: вход с карточки → загрузка изображения → текст поверх →
 * сохранение → миниатюра на карточке.
 *
 * Ключевое свойство решения: картинка живёт вложением (`assets`), а в шапке
 * книги остаются только id и строки. Поэтому после сохранения в записи книги
 * обязан появиться `assetId`, а на карточке — превью, которое читается лениво.
 */

const BOOK_ID = 'cover-e2e-book';

const BOOK: BookFixture = {
  id: BOOK_ID,
  title: 'Обложка и текст',
  genre: 'Проза',
  synopsis: 'Книга для проверки обложки.',
  chapters: [{ id: 'cover-e2e-ch-1', number: 1, title: 'Пролог', plan: '', content: 'Начало.' }],
};

/** Крошечная картинка: canvas уменьшит её и пересохранит в JPEG. */
const SAMPLE = {
  name: 'обложка.svg',
  mimeType: 'image/svg+xml',
  buffer: Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#1c1917"/><circle cx="300" cy="360" r="180" fill="#7c3aed"/></svg>'
  ),
};

test('обложка: загрузка файла, текст поверх и миниатюра на карточке книги', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Вход — с карточки книги в разделе «Книги». Обложка живёт в меню «⋯»:
  // редкие действия карточки собраны там (итерация 95), иконкой остались
  // только саммари и выгрузка.
  await page.getByRole('navigation').getByRole('button', { name: 'Книги', exact: true }).click();
  await pickMenuItem(page, `project-more-${BOOK_ID}`, `project-cover-action-${BOOK_ID}`);

  const dialog = page.getByTestId('cover-dialog');
  await expect(dialog).toBeVisible();

  // Изображение: файл уходит во вложения, превью показывает его сразу.
  await page.getByTestId('cover-file-input').setInputFiles(SAMPLE);
  await expect(page.getByTestId('cover-preview').locator('img')).toBeVisible();

  // Текст на обложке правится и живёт в книге, а не в картинке.
  await page.getByTestId('cover-title-input').fill('Обложка и текст');
  await page.getByTestId('cover-author-input').fill('И. Автор');
  await expect(page.getByTestId('cover-preview')).toContainText('И. Автор');

  await page.getByTestId('cover-save').click();
  await expect(dialog).toHaveCount(0);

  // В шапке книги — только адрес вложения: байты в неё не поехали.
  await expect
    .poll(() => readRecordValue(page, 'books', BOOK_ID), { timeout: 10_000 })
    .toContain('assetId');

  // Миниатюра на карточке читается из вложений и кликабельна.
  await expect(page.getByTestId(`project-cover-${BOOK_ID}`)).toBeVisible();
});

test('промпт обложки: шаблон и ИИ — два явных выбора, крючок пуст', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByRole('navigation').getByRole('button', { name: 'Книги', exact: true }).click();
  await pickMenuItem(page, `project-more-${BOOK_ID}`, `project-cover-action-${BOOK_ID}`);

  const dialog = page.getByTestId('cover-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('cover-collect-template')).toBeVisible();
  await expect(dialog.getByTestId('cover-collect-ai')).toBeVisible();

  await dialog.getByTestId('cover-collect-template').click();
  await expect(dialog.getByTestId('cover-prompt-input')).not.toHaveValue('');
  await expect(dialog.getByTestId('cover-prompt-source')).toContainText('шаблон');
  await expect(dialog.getByTestId('cover-tagline-input')).toHaveValue('');

  await dialog.getByTestId('cover-save').click();
  await expect(dialog).toHaveCount(0);
});

test('диалог обложки открывается из рабочей зоны тем же диалогом', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Меню книги в верхней строке рабочей зоны: второй вход, тот же диалог.
  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-cover').click();
  await expect(page.getByTestId('cover-dialog')).toBeVisible();
});
