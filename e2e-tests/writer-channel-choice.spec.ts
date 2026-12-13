import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Главный CTA уважает канал этапа.
 *
 * Раньше «Написать текст» шла мимо пайплайна и всегда вызывала API, даже когда
 * этап «проза» работал в режиме «Чат». Теперь режим виден сегментом
 * `Пайплайн | API | Чат` рядом с кнопкой, а в режиме «Пайплайн» клик открывает
 * диалог выбора канала («Открыть чат» ведёт в тот же `ExternalPromptDialog`, что
 * и «Промпт этапа…», без затрат API).
 *
 * Явный выбор сегмента сильнее памяти пары «книга + этап», поэтому диалог
 * появляется только в режиме «Пайплайн»: иначе автор ответил бы на вопрос,
 * ответ на который уже дан переключателем.
 */

const BOOK: BookFixture = {
  id: 'writer-channel-book',
  title: 'Канал этапа',
  genre: 'Фэнтези',
  synopsis: 'Этап «проза» выполняется во внешнем чате.',
  pipeline: {
    id: 'writer-channel-pipeline',
    name: 'Чат для текста',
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
        mode: 'external',
        externalChatId: 'kimi',
      },
    ],
  },
  chapters: [
    {
      id: 'wc-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
    },
  ],
};

test('этап «проза» в режиме чата предлагает выбор канала и не тратит API', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);

  // Считаем только сетевые POST-запросы: провайдер/прокси — это вызов API.
  const apiCalls: string[] = [];
  page.on('request', request => {
    if (request.method() !== 'POST') return;
    const url = request.url();
    if (/api\.deepseek\.com|api\.openai\.com|openrouter\.ai|\/api\/proxy|\/api\/chat/i.test(url)) {
      apiCalls.push(url);
    }
  });

  await gotoApp(page);

  const cta = page.getByTestId('action-bar-primary');
  await expect(cta).toBeVisible();
  // Сегмент стоит на «Пайплайне» — то есть «как настроено у книги»: вопрос о
  // канале задаёт главный CTA, потому что память выбора ещё пуста.
  await expect(page.getByTestId('stage-channel-pipeline')).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  await cta.click();

  const channelDialog = page.getByTestId('stage-channel-dialog');
  await expect(channelDialog).toBeVisible();
  await expect(channelDialog).toContainText('работает через чат');

  // Смета и маршрут — до клика: объём главы, цена API и то, что чат не тратит
  // токены. Это ответ на боль «кредиты непонятны до генерации».
  const facts = page.getByTestId('stage-channel-facts');
  await expect(facts).toContainText('800–1600 сл.');
  await expect(facts).toContainText('токены API не тратятся');
  await expect(page.getByTestId('stage-channel-api-estimate')).toContainText(
    'токенов ответа'
  );

  await page.getByTestId('stage-channel-chat').click();

  // Открылся тот же внешний контур, что и у «Промпт этапа…».
  await expect(page.getByText(/Внешний чат:/).first()).toBeVisible();
  expect(apiCalls).toEqual([]);
});

/**
 * Явный сегмент сильнее памяти выбора канала: в режимах «API»/«Чат» диалог
 * выбора не открывается вовсе — ответ уже дан переключателем.
 */
test('в режиме «Чат» диалог выбора канала не появляется', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('stage-channel-external').click();
  await page.getByTestId('action-bar-primary').click();

  // Сразу внешний контур: вопрос «через что писать?» не задаётся.
  await expect(page.getByText(/Внешний чат:/).first()).toBeVisible();
  await expect(page.getByTestId('stage-channel-dialog')).toHaveCount(0);
});
