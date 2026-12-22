import { expect, test } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';

/**
 * «Настройки → Изображения»: провайдер, модель и проверка списка.
 *
 * Сеть подменяем: тест не должен зависеть от запущенного FLUX. Проверяем UX
 * выбора модели и то, что запрос идёт через наш `/api/images/models`.
 */
test('настройки изображений проверяют провайдера и запоминают модель', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    id: 'image-settings-book',
    title: 'Настройки изображений',
    genre: 'Проза',
    synopsis: 'Книга для проверки настроек.',
    chapters: [{ id: 'is-ch-1', number: 1, title: 'Первая', plan: '', content: 'Текст.' }],
  });
  await page.route('**/api/images/models**', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: [{ id: 'FLUX.2-klein-4B' }, { id: 'flux-test' }] }),
    })
  );
  await gotoApp(page);

  await page.getByTestId('app-tab-settings').first().click();
  await page.getByRole('button', { name: 'Подключение' }).click();
  await page.getByTestId('settings-expert-service-toggle').click();
  const card = page.getByTestId('image-settings-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Локальный OpenAI-совместимый');

  await card.getByTestId('image-settings-check').click();
  await expect(card.getByTestId('image-settings-models')).toContainText('flux-test');
  await card.getByRole('button', { name: 'flux-test' }).click();
  await expect(card.getByTestId('image-settings-model')).toHaveValue('flux-test');
});


test('настройки изображений доступны в разделе «Ключи и модели API»', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    id: 'image-settings-api-book',
    title: 'Изображения в API',
    genre: 'Проза',
    synopsis: 'Книга для проверки вкладки изображений.',
    chapters: [{ id: 'is-api-ch-1', number: 1, title: 'Первая', plan: '', content: 'Текст.' }],
  });
  await gotoApp(page);

  await page.getByTestId('app-tab-settings').first().click();
  await expect(page.getByTestId('settings-nav-service')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('settings-nav-service').click();
  await page.getByTestId('settings-open-api').click();
  const dialog = page.getByRole('dialog', { name: 'Ключи и модели API' });
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('api-settings-tab-images').click();
  await expect(dialog.getByTestId('image-settings-card')).toBeVisible();
  await expect(dialog.getByTestId('image-settings-provider')).toBeVisible();
});
