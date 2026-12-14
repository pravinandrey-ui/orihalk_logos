import { expect, test } from './fixtures/app';
import { gotoApp, readRecordValue, seedBook, type BookFixture } from './fixtures/book';
import { pickMenuItem } from './helpers/radixMenu';

/**
 * «Изображение»: загрузка файла привязывается к сущности, а не теряется.
 *
 * Генерация требует локального сервера с image-модулем, поэтому e2e проверяет
 * детерминированный путь загрузки — он же остаётся запасным для пользователя.
 */
const BOOK_ID = 'image-studio-book';
const BOOK: BookFixture = {
  id: BOOK_ID,
  title: 'Изображения',
  genre: 'Научная фантастика',
  synopsis: 'Книга для проверки изображений.',
  chapters: [
    { id: 'image-ch-1', number: 1, title: 'Смена', plan: 'Громов в бункере.', content: 'Текст.' },
  ],
  entities: {
    characters: [
      { id: 'image-char-1', name: 'Виктор', description: 'Инженер.', status: 'active' },
    ],
    locations: [],
    items: [],
    plotLines: [],
  },
};

const SAMPLE = {
  name: 'portrait.svg',
  mimeType: 'image/svg+xml',
  buffer: Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#1c1917"/></svg>'
  ),
};

test('изображение сущности сохраняется вложением', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await pickMenuItem(page, 'action-bar-menu', 'action-bar-image-studio');
  const dialog = page.getByTestId('image-studio-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('image-studio-subject').selectOption('character:image-char-1');
  await dialog.getByTestId('image-studio-file-input').setInputFiles(SAMPLE);
  await expect(dialog.getByTestId('image-studio-preview')).toBeVisible();
  await dialog.getByTestId('image-studio-attach').click();
  await expect(dialog).toHaveCount(0);

  await expect
    .poll(() => readRecordValue(page, 'entities', BOOK_ID), { timeout: 10_000 })
    .toContain('imageAssetId');
});

test('генерация через провайдера: превью и привязка к персонажу', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await page.route('**/api/images', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: [
          {
            b64_json:
              'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
          },
        ],
      }),
    })
  );
  await gotoApp(page);

  await pickMenuItem(page, 'action-bar-menu', 'action-bar-image-studio');
  const dialog = page.getByTestId('image-studio-dialog');
  await dialog.getByTestId('image-studio-subject').selectOption('character:image-char-1');
  await dialog.getByTestId('image-studio-generate').click();
  await expect(dialog.getByTestId('image-studio-preview')).toBeVisible();
  await dialog.getByTestId('image-studio-attach').click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(() => readRecordValue(page, 'entities', BOOK_ID), { timeout: 10_000 })
    .toContain('imageAssetId');
});
