import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * «Источники ИИ» в настройках API: единый порядок источников, гейт выбора
 * модели до проверки ключа и честный текст про хранилище ключей.
 *
 * Проверяем именно то, из-за чего блок переделывали: список моделей источника
 * больше не показывается до подтверждения ключа, модалка открывается на текущем
 * основном провайдере, а порядок табов совпадает с порядком в мастере.
 */

const BOOK: BookFixture = {
  id: 'api-sources-book-1',
  title: 'Тихий порт',
  genre: 'Мистика',
  synopsis: 'Книга для проверки источников ИИ.',
  chapters: [
    {
      id: 'api-sources-ch-1',
      number: 1,
      title: 'Глава 1: Прилив',
      content: 'Море молчало всю ночь.',
    },
  ],
};

async function openApiSettings(page: Page): Promise<void> {
  // Подключение ИИ живёт в «Настройках → Подключение», а не в меню профиля.
  await page.getByTestId('app-tab-settings').click();
  await expect(page.getByTestId('settings-nav-service')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('settings-nav-service').click();
  await page.getByTestId('settings-open-api').click();
  await expect(
    page.getByRole('heading', { name: 'Ключи и модели API' })
  ).toBeVisible();
}

test('источники идут в едином порядке, а модели закрыты до проверки ключа', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openApiSettings(page);

  const tabs = page.locator('[data-testid^="provider-tab-"]');
  await expect(tabs).toHaveText([
    'DeepSeek',
    'Локальная',
    'OpenRouter',
    'OpenCode Go',
    'OpenAI',
    'Gemini',
    'Anthropic',
  ]);

  // Модалка открывается на текущем основном провайдере, а не всегда на OpenRouter.
  await expect(page.getByTestId('provider-tab-deepseek')).toHaveAttribute('aria-pressed', 'true');

  // Гейт: ключа нет — списка моделей нет, вместо него плашка с замком.
  await expect(page.getByTestId('provider-models-locked')).toBeVisible();
  await expect(page.getByTestId('provider-models-list')).toHaveCount(0);

  // Дисклеймер честно называет драйвер хранения (IndexedDB), а не localStorage.
  const disclaimer = page.getByText(/Ключи сохраняются в локальном хранилище браузера/);
  await expect(disclaimer).toBeVisible();
  await expect(disclaimer).toContainText('IndexedDB');
});

test('проверка ключа открывает список моделей, а правка ключа снова его закрывает', async ({
  page,
}) => {
  const models = {
    data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }],
  };
  const corsHeaders = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
  };

  // Список моделей отдаёт либо backend-прокси, либо сам источник — мокаем оба пути.
  await page.route('**/api/models', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: corsHeaders,
      body: JSON.stringify(models),
    })
  );
  await page.route('https://api.deepseek.com/models', async route => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: corsHeaders,
      body: JSON.stringify(models),
    });
  });

  await page.setViewportSize({ width: 1100, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openApiSettings(page);

  await page.getByTestId('provider-api-key').fill('sk-test-deepseek');
  await page.getByTestId('provider-models-verify').click();

  const list = page.getByTestId('provider-models-list');
  await expect(list).toBeVisible();
  await expect(list).toContainText('deepseek-chat');
  await expect(list).toContainText('deepseek-reasoner');

  // Выбор модели доступен и меняет действующую модель.
  await list.getByText('deepseek-reasoner').first().click();
  await expect(page.getByTestId('provider-current-model')).toHaveText('deepseek-reasoner');

  // Правка ключа снимает подтверждение — выбор из источника снова закрыт.
  await page.getByTestId('provider-api-key').fill('sk-test-deepseek-2');
  await expect(page.getByTestId('provider-models-locked')).toBeVisible();
  await expect(page.getByTestId('provider-models-list')).toHaveCount(0);
});
