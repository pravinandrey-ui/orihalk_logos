import { type Page, type Route } from '@playwright/test';
import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Нативная панель локальных моделей без GPU и без настоящего Ollama.
 *
 * Все запросы к `http://localhost:11434` подменяются `page.route`: список моделей
 * (OpenAI-формат и фолбэк `/api/tags`), пятишаговая диагностика, CORS и
 * стриминговый тест-чат. Проверяем и главное архитектурное правило: локальный
 * сервер не должен дёргать наш серверный прокси `/api/*`.
 */

const BASE = 'http://localhost:11434';
const MODEL = 'qwen2.5:7b';

const BOOK: BookFixture = {
  id: 'local-models-book',
  title: 'Тихий сервер',
  genre: 'Проза',
  synopsis: 'Книга для проверки панели локальных моделей.',
  chapters: [{ id: 'local-models-ch-1', number: 1, title: 'Пролог', content: 'Море молчало.' }],
};

const ANSWER = 'Море молчало.';

const SSE_BODY = [
  'data: {"choices":[{"delta":{"content":"Море"}}]}',
  '',
  'data: {"choices":[{"delta":{"content":" молчало."}}]}',
  '',
  'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":7,"completion_tokens":3,"total_tokens":10}}',
  '',
  'data: [DONE]',
  '',
].join('\n');

interface ChatRequestBody {
  model: string;
  messages: Array<{ role: string; content: string }>;
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
}

interface MockOptions {
  /** Что отвечает список моделей. */
  models?: 'openai' | 'ollama' | 'empty' | 'error' | 'cors';
  /** Что делает чат-эндпоинт. */
  chat?: 'sse' | 'hang';
}

function fulfill(
  route: Route,
  status: number,
  body: string,
  contentType = 'application/json',
  cors = true
): void {
  const headers: Record<string, string> = { 'content-type': contentType };
  if (cors) {
    headers['access-control-allow-origin'] = '*';
    headers['access-control-allow-headers'] = 'content-type, authorization';
    headers['access-control-allow-methods'] = 'GET, POST, OPTIONS';
  } else {
    // Playwright сам дописывает ACAO, если его нет: нужен явно чужой origin,
    // иначе «CORS-запрет» в тесте тихо превратится в успешный ответ.
    headers['access-control-allow-origin'] = 'http://cors-blocked.invalid';
  }
  void route.fulfill({ status, headers, body });
}

/** Подмена локального сервера; возвращает Bodies запросов к чату. */
async function mockLocalServer(page: Page, options: MockOptions = {}): Promise<ChatRequestBody[]> {
  const chatBodies: ChatRequestBody[] = [];
  const cors = options.models !== 'cors';

  await page.route(`${BASE}/**`, route => {
    const url = route.request().url();
    const method = route.request().method();
    if (method === 'OPTIONS') {
      fulfill(route, 204, '', 'text/plain', cors);
      return;
    }
    if (url.includes('/v1/models')) {
      if (options.models === 'error') {
        void route.abort('failed');
      } else if (options.models === 'empty') {
        fulfill(route, 200, '{"data":[]}', 'application/json', cors);
      } else if (options.models === 'ollama') {
        // Ollama не знает /v1/models — запасной путь ниже должен выручить.
        fulfill(route, 404, '{"error":"not found"}', 'application/json', cors);
      } else {
        fulfill(route, 200, `{"data":[{"id":"${MODEL}"},{"id":"llama3.1:8b"}]}`, 'application/json', cors);
      }
      return;
    }
    if (url.includes('/api/tags')) {
      if (options.models === 'error') {
        void route.abort('failed');
      } else if (options.models === 'empty') {
        fulfill(route, 200, '{"models":[]}', 'application/json', cors);
      } else if (options.models === 'ollama') {
        fulfill(route, 200, '{"models":[{"name":"ollama-model:7b"}]}', 'application/json', cors);
      } else {
        fulfill(route, 404, '{"error":"not found"}', 'application/json', cors);
      }
      return;
    }
    if (url.includes('/v1/chat/completions')) {
      const raw = route.request().postData();
      if (raw) chatBodies.push(JSON.parse(raw) as ChatRequestBody);
      if (options.chat === 'hang') {
        // Запрос висит: это единственный способ честно проверить «Прервать».
        return;
      }
      fulfill(route, 200, SSE_BODY, 'text/event-stream', cors);
      return;
    }
    fulfill(route, 404, '{}', 'application/json', cors);
  });

  return chatBodies;
}

async function openLocalModels(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByTestId('app-tab-settings').click();
  await expect(page.getByTestId('settings-nav')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('settings-nav-service').click();
  await page.getByTestId('settings-expert-service-toggle').click();
  await page.getByTestId('settings-open-local-models').click();
  await expect(page.getByTestId('local-models-dialog')).toBeVisible({ timeout: 20_000 });
}

test('карточка открывает нативную панель: адрес, 5 шагов проверки и выбор модели', async ({ page }) => {
  await mockLocalServer(page, { models: 'openai', chat: 'sse' });
  await openLocalModels(page);

  await expect(page.getByTestId('local-models-base-url')).toHaveValue(BASE);
  await expect(page.getByTestId('local-models-list')).toBeVisible();
  await expect(page.getByTestId('local-chat-no-model')).toBeVisible();

  await page.getByTestId(`local-model-option-${MODEL}`).click();
  await expect(page.getByTestId(`local-model-option-${MODEL}`)).toHaveAttribute('data-selected', 'true');
  await expect(page.getByTestId('local-chat-no-model')).toHaveCount(0);

  await page.getByTestId('local-models-check').click();
  const diagnostics = page.getByTestId('local-models-diagnostics');
  await expect(diagnostics.locator('li')).toHaveCount(5);
  for (const step of ['url', 'protocol', 'reachable', 'models', 'chat']) {
    await expect(page.getByTestId(`local-models-step-${step}`)).toHaveAttribute('data-status', 'ok');
  }

  // «Замерить скорость» — тот же блок, что и в ключах API: замер доступен здесь.
  await expect(page.getByTestId('provider-local-latency')).toBeVisible();
  await page.getByRole('button', { name: 'Замерить скорость' }).click();
  await expect(page.getByTestId('provider-local-latency')).toContainText('первый ответ');
});

test('список моделей падает с /v1/models на /api/tags и не ходит в наш /api/*', async ({ page }) => {
  const proxyRequests: string[] = [];
  page.on('request', request => {
    const url = request.url();
    if (url.includes('/api/models') || url.includes('/api/health')) proxyRequests.push(url);
  });
  await mockLocalServer(page, { models: 'ollama', chat: 'sse' });
  await openLocalModels(page);

  await expect(page.getByTestId('local-models-list')).toContainText('ollama-model:7b');
  await expect(proxyRequests).toEqual([]);
});

test('пустой список и недоступный сервер — разные состояния', async ({ page }) => {
  await mockLocalServer(page, { models: 'empty', chat: 'sse' });
  await openLocalModels(page);
  await expect(page.getByTestId('local-models-empty')).toBeVisible();
  await expect(page.getByTestId('local-models-list')).toHaveCount(0);
});

test('недоступный сервер: ошибка списка и причина в диагностике', async ({ page }) => {
  await mockLocalServer(page, { models: 'error', chat: 'sse' });
  await openLocalModels(page);

  await expect(page.getByTestId('local-models-error')).toBeVisible();
  await page.getByTestId('local-models-check').click();
  await expect(page.getByTestId('local-models-step-reachable')).toHaveAttribute('data-status', 'error');
  await expect(page.getByTestId('local-models-step-reachable')).toContainText('не отвечает');
  await expect(page.getByTestId('local-models-fix')).toBeVisible();
});

test('CORS показан отдельно от «сервер выключен»', async ({ page }) => {
  await mockLocalServer(page, { models: 'cors', chat: 'sse' });
  await openLocalModels(page);

  await expect(page.getByTestId('local-models-error')).toBeVisible();
  await page.getByTestId('local-models-check').click();
  await expect(page.getByTestId('local-models-step-reachable')).toHaveAttribute('data-status', 'error');
  await expect(page.getByTestId('local-models-step-reachable')).toContainText('CORS');
});

test('тест-чат стримит, считает метрики и переносит историю в следующий вызов', async ({ page }) => {
  const bodies = await mockLocalServer(page, { models: 'openai', chat: 'sse' });
  await openLocalModels(page);
  await page.getByTestId(`local-model-option-${MODEL}`).click();

  await page.getByTestId('local-chat-system').fill('Ты тестовый помощник.');
  await page.getByTestId('local-chat-temperature').fill('0.3');
  await page.getByTestId('local-chat-max-tokens').fill('64');
  // Таймаут чата — тот же конфиг, что и у блока замера скорости.
  await page.getByTestId('local-chat-timeout').fill('2');
  await page.getByTestId('local-chat-timeout').blur();
  await expect(page.getByTestId('provider-local-timeout')).toHaveValue('2');
  await page.getByTestId('local-chat-input').fill('Привет');
  await page.getByTestId('local-chat-send').click();

  await expect(page.getByTestId('local-chat-message-1')).toContainText(ANSWER);
  const metrics = page.getByTestId('local-chat-metrics');
  await expect(metrics).toContainText('первый токен');
  await expect(metrics).toContainText('т/с');

  expect(bodies).toHaveLength(1);
  expect(bodies[0].model).toBe(MODEL);
  expect(bodies[0].stream).toBe(true);
  expect(bodies[0].temperature).toBe(0.3);
  expect(bodies[0].max_tokens).toBe(64);
  expect(bodies[0].messages[0]).toEqual({ role: 'system', content: 'Ты тестовый помощник.' });
  expect(bodies[0].messages.at(-1)).toEqual({ role: 'user', content: 'Привет' });

  await page.getByTestId('local-chat-input').fill('Ещё вопрос');
  await page.getByTestId('local-chat-send').click();
  await expect(page.getByTestId('local-chat-message-3')).toContainText(ANSWER);

  expect(bodies).toHaveLength(2);
  expect(bodies[1].messages).toHaveLength(4);
  expect(bodies[1].messages[1]).toEqual({ role: 'user', content: 'Привет' });
  expect(bodies[1].messages[2]).toEqual({ role: 'assistant', content: ANSWER });
});

test('история тест-чата живёт в сессии, но не сохраняется на диск', async ({ page }) => {
  await mockLocalServer(page, { models: 'openai', chat: 'sse' });
  await openLocalModels(page);
  await page.getByTestId(`local-model-option-${MODEL}`).click();
  await page.getByTestId('local-chat-input').fill('Запомни меня');
  await page.getByTestId('local-chat-send').click();
  await expect(page.getByTestId('local-chat-message-1')).toContainText(ANSWER);

  // Закрытие панели не обрывает сессию: история остаётся в смонтированном модале.
  await page.getByTestId('dialog-close').click();
  await expect(page.getByTestId('local-models-dialog')).toHaveCount(0);
  await page.getByTestId('settings-open-local-models').click();
  await expect(page.getByTestId('local-models-dialog')).toBeVisible();
  await expect(page.getByTestId('local-chat-message-0')).toContainText('Запомни меня');

  // Перезагрузка — уже новая сессия: диалог чистый, модель на месте.
  await page.reload();
  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-service').click();
  await page.getByTestId('settings-expert-service-toggle').click();
  await page.getByTestId('settings-open-local-models').click();
  await expect(page.getByTestId('local-models-dialog')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('local-chat-history')).toContainText('Напишите сообщение');
});

test('«Прервать» останавливает генерацию и показывает состояние отмены', async ({ page }) => {
  await mockLocalServer(page, { models: 'openai', chat: 'hang' });
  await openLocalModels(page);
  await page.getByTestId(`local-model-option-${MODEL}`).click();

  await page.getByTestId('local-chat-input').fill('Ждём ответ');
  await page.getByTestId('local-chat-send').click();
  await expect(page.getByTestId('local-chat-streaming')).toBeVisible();

  await page.getByTestId('local-chat-abort').click();
  await expect(page.getByTestId('local-chat-aborted')).toBeVisible();
  await expect(page.getByTestId('local-chat-abort')).toBeDisabled();
});

test('ссылка «Ключи и модели API» уводит в один диалог ключей', async ({ page }) => {
  await mockLocalServer(page, { models: 'openai', chat: 'sse' });
  await openLocalModels(page);

  await expect(page.getByTestId('provider-local-latency')).toBeVisible();
  await page.getByTestId('local-models-open-api-settings').click();
  await expect(page.getByRole('dialog', { name: 'Ключи и модели API' })).toBeVisible();
  await expect(page.getByTestId('local-models-dialog')).toHaveCount(0);
});
