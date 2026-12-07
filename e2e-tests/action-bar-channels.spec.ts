import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import { gotoApp, registerStorageCleanup, seedBook, type BookFixture } from './fixtures/book';

/**
 * Сегмент канала ручного запуска `Пайплайн | API | Чат` в строке действий.
 *
 * Одно значение на сессию рабочей зоны:
 *  - «Пайплайн» (дефолт) — что настроено у книги, поведение не меняется;
 *  - «API» / «Чат» — принудительно для любого ручного запуска.
 *
 * Сегмент **не** переключается вместе с этапом: раньше переопределение было
 * поэтапным, и выбранный «Чат» слетал при переходе на другой чипс — запуск уходил
 * в API. В книгу канал не пишется вовсе (ARCHITECTURE §6).
 */

/**
 * Проза через API: текущий этап — «Текст», провенанс — API.
 *
 * Пайплайн задан книге явно: «молча в API» больше не бывает, поэтому этап без
 * прописанного режима получает канал из настроек («Внешний чат»). Тест про
 * сегмент канала должен стоять на явном `mode: 'api'`, иначе он проверяет не то.
 */
const PROSE_API_BOOK: BookFixture = {
  id: 'channels-prose-api',
  title: 'Канал прозы',
  genre: 'Фэнтези',
  synopsis: 'Текущий этап «Текст» настроен на API.',
  pipeline: {
    id: 'channels-prose-api-pipeline',
    name: 'План и текст через API',
    stages: [
      {
        id: 'plan',
        agentId: 'outliner',
        kind: 'plan',
        label: 'План',
        icon: 'plan',
        enabled: true,
        mode: 'api',
      },
      {
        id: 'text',
        agentId: 'writer',
        kind: 'prose',
        label: 'Текст',
        icon: 'pen',
        enabled: true,
        mode: 'api',
      },
    ],
  },
  chapters: [
    {
      id: 'chc-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена: город под дождём.',
    },
  ],
};

/**
 * Критика настроена на внешний чат: провенанс `external`.
 *
 * Этап выбран нарочно не проза: у «Текста» перед API стоит вопрос о свежести
 * Библии, и тест про маршрут канала упирался бы в диалог вместо запроса.
 */
const CRITIQUE_EXTERNAL_BOOK: BookFixture = {
  id: 'channels-critique-external',
  title: 'Критика в чате',
  genre: 'Мистика',
  synopsis: 'Этап «Критика» настроен на внешний чат.',
  pipeline: {
    id: 'channels-critique-external-pipeline',
    name: 'Только критика',
    stages: [
      {
        id: 'critique',
        agentId: 'critic',
        kind: 'analysis',
        label: 'Критика',
        icon: 'star',
        enabled: true,
        mode: 'external',
        externalChatId: 'kimi',
      },
    ],
  },
  chapters: [
    {
      id: 'chc-ch-3',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Текст первой главы, по которому работает критик.',
    },
  ],
};

/** Три этапа: проза через API, критика — во внешнем чате. */
const MIXED_CHANNEL_BOOK: BookFixture = {
  id: 'channels-mixed',
  title: 'Смешанный канал',
  genre: 'Мистический детектив',
  synopsis: 'Проза через API, критика во внешнем чате.',
  pipeline: {
    id: 'channels-mixed-pipeline',
    name: 'Текст и критика',
    stages: [
      {
        id: 'plan',
        agentId: 'outliner',
        kind: 'plan',
        label: 'План',
        icon: 'plan',
        enabled: true,
        mode: 'api',
      },
      {
        id: 'text',
        agentId: 'writer',
        kind: 'prose',
        label: 'Текст',
        icon: 'pen',
        enabled: true,
        mode: 'api',
      },
      {
        id: 'critique',
        agentId: 'critic',
        kind: 'analysis',
        label: 'Критика',
        icon: 'star',
        enabled: true,
        mode: 'external',
        externalChatId: 'kimi',
      },
    ],
  },
  chapters: [
    {
      id: 'chc-ch-2',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Текст первой главы, по которому работает критик.',
    },
  ],
};

/** Ключ API до загрузки: сегмент «API» перестаёт гаснуть. */
async function seedApiKey(page: Page): Promise<void> {
  registerStorageCleanup({ localKeys: [STORAGE_KEYS.apiKeys] });
  await page.addInitScript(key => {
    window.localStorage.setItem(key as string, JSON.stringify({ deepseek: 'sk-e2e-test' }));
  }, STORAGE_KEYS.apiKeys);
}

/** Считаем только POST к провайдеру: он и есть «запрос за токены». */
function trackProviderCalls(page: Page): string[] {
  const calls: string[] = [];
  page.on('request', request => {
    if (request.method() !== 'POST') return;
    const url = request.url();
    if (/api\.deepseek\.com|api\.openai\.com|openrouter\.ai|\/api\/proxy|\/api\/chat/i.test(url)) {
      calls.push(url);
    }
  });
  return calls;
}

test('по умолчанию активен «Пайплайн» и он не переключается вместе с этапом', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, MIXED_CHANNEL_BOOK);
  await gotoApp(page);

  // Текущий этап — «Критика» (внешний чат), но сегмент показывает выбор сессии.
  await expect(page.locator('[data-chip-id="critique"]')).toHaveAttribute(
    'aria-current',
    'step'
  );
  await expect(page.getByTestId('stage-channel-pipeline')).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  // Перешли на «Текст» (API) — сегмент остался на «Пайплайне».
  await page.locator('[data-chip-id="text"]').click();
  await expect(page.getByTestId('stage-channel-pipeline')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(page.getByTestId('stage-channel-api')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('stage-channel-external')).toHaveAttribute(
    'aria-pressed',
    'false'
  );
});

test('выбрал «Чат» — на другом этапе «Чат» остаётся (регресс)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, MIXED_CHANNEL_BOOK);
  await gotoApp(page);

  await page.getByTestId('stage-channel-external').click();
  await expect(page.getByTestId('stage-channel-external')).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  // Навигация по этапам — привычка «работаю через чат» не гаснет.
  await page.locator('[data-chip-id="text"]').click();
  await expect(page.getByTestId('stage-channel-external')).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  await page.getByTestId('pipeline-stage-list').click();
  await page.getByTestId('pipeline-stage-option-plan').click();
  await page.mouse.move(0, 0);
  await expect(page.getByTestId('stage-channel-external')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
});

test('«Чат» у ручного запуска открывает внешний диалог вместо запроса к API', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, PROSE_API_BOOK);
  const providerCalls = trackProviderCalls(page);
  await gotoApp(page);

  await expect(page.getByTestId('stage-channel-pipeline')).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  await page.getByTestId('stage-channel-external').click();
  await expect(page.getByTestId('stage-channel-external')).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  await page.getByTestId('action-bar-primary').click();

  // Явный выбор важнее режима этапа: диалог внешнего чата, без оверлея API.
  await expect(page.getByText(/Внешний чат:/).first()).toBeVisible();
  await expect(page.getByTestId('api-activity-overlay')).toHaveCount(0);
  expect(providerCalls).toEqual([]);
});

test('«API» уводит в провайдера даже там, где этап настроен на чат', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedApiKey(page);
  await seedBook(page, CRITIQUE_EXTERNAL_BOOK);
  const providerCalls = trackProviderCalls(page);
  // Провайдера глушим: тест про маршрут запуска, а не про ответ модели.
  await page.route(/api\.deepseek\.com|openrouter\.ai|api\.openai\.com/, route => route.abort());
  await gotoApp(page);

  await page.getByTestId('stage-channel-api').click();
  await expect(page.getByTestId('stage-channel-api')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('action-bar-primary').click();

  // Запрос к провайдеру есть, диалога внешнего чата нет: явный выбор сильнее
  // провенанса этапа (раньше маршрут решала настройка книги).
  await expect.poll(() => providerCalls.length, { timeout: 15_000 }).toBeGreaterThan(0);
  await expect(page.getByText(/Внешний чат:/)).toHaveCount(0);
});

test('без ключа сегмент «API» гаснет, с ключом — переключается обратно', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, PROSE_API_BOOK);
  await gotoApp(page);

  // Ключа нет: API недоступен, но «Пайплайн» и «Чат» остаются рабочими.
  await expect(page.getByTestId('stage-channel-api')).toBeDisabled();
  await expect(page.getByTestId('stage-channel-pipeline')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(page.getByTestId('stage-channel-external')).toBeEnabled();
});

test('с ключом API сегмент переключается в обе стороны', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedApiKey(page);
  await seedBook(page, PROSE_API_BOOK);
  await gotoApp(page);

  const api = page.getByTestId('stage-channel-api');
  const pipeline = page.getByTestId('stage-channel-pipeline');
  await expect(api).toBeEnabled();
  await expect(pipeline).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('stage-channel-external').click();
  await expect(api).toHaveAttribute('aria-pressed', 'false');

  await api.click();
  await expect(api).toHaveAttribute('aria-pressed', 'true');

  await pipeline.click();
  await expect(pipeline).toHaveAttribute('aria-pressed', 'true');
  await expect(api).toHaveAttribute('aria-pressed', 'false');
});
