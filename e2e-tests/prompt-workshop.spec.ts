import { test, expect } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import type { Pipeline } from '../src/types/pipeline';

/**
 * «Промпт-мастерская» (Детали → Промпт-мастерская) — хаб внешних промптов:
 * обёртка этапа (глобально / по чату / по агенту), промпт идей, промпт стиля,
 * проверка разбора ответа и справка.
 *
 * Проверяем ключевые поведения: превью подставляет ИМЯ чата (а не id), валидация
 * ловит опечатки в плейсхолдерах, не теряя черновик при смене цели, пресет и
 * выбор агента меняют превью, а секция «Где используется» ведёт в пайплайны.
 */

async function openPromptWorkshop(page: import('@playwright/test').Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoApp(page);
  // Вкладку берём именно из шапки: в дереве глав есть кнопка «Детали главы».
  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-advanced').click();
  // Под-вкладки раздела — сегменты с role="tab", а не кнопки.
  await page.getByRole('tab', { name: 'Промпт-мастерская' }).click();
  await expect(page.getByRole('tab', { name: 'Промпт-мастерская' })).toHaveAttribute('aria-selected', 'true');
}

/** Книга с внешним этапом пайплайна: даёт реальное превью и список применения обёртки. */
const PIPELINE_WITH_EXTERNAL_STAGE: Pipeline = {
  id: 'pipeline-workshop',
  name: 'Внешний прогон',
  stages: [
    {
      id: 'text',
      agentId: 'writer',
      kind: 'prose',
      label: 'Текст главы',
      icon: 'pen',
      enabled: true,
      mode: 'api',
    },
    {
      id: 'world',
      agentId: 'entityExtractor',
      kind: 'world',
      label: 'Мир',
      icon: 'globe',
      enabled: true,
      mode: 'external',
      externalChatId: 'deepseek',
    },
  ],
};

const BOOK_WITH_EXTERNAL_STAGE = {
  id: 'book-workshop',
  title: 'Маяк на краю',
  genre: 'Мистика',
  synopsis: 'Смотритель маяка находит дневник, предсказывающий шторма.',
  pipeline: PIPELINE_WITH_EXTERNAL_STAGE,
  chapters: [
    {
      id: 'chapter-1',
      number: 1,
      title: 'Глава 1: Маяк',
      plan: 'Пролог: смотритель поднимается на маяк.',
      content: 'Ветер рвал штормовку, а маяк молчал.',
    },
  ],
};

test('сохраняет глобальную обёртку и подставляет имя чата в превью', async ({ page }) => {
  await openPromptWorkshop(page);

  const textarea = page.getByTestId('external-template-textarea');
  const preview = page.getByTestId('external-template-preview');

  await textarea.fill('ПРАВИЛО {{chatName}}\n{{system}}\n===\n{{user}}');

  // Превью отражает правку, а кнопка сохранения подсказывает о несохранённом.
  await expect(preview).toContainText('ПРАВИЛО');
  await expect(page.getByText('Не сохранено')).toBeVisible();

  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByText('Не сохранено')).toHaveCount(0);

  // Переопределение под конкретный чат: в превью разворачивается имя чата,
  // а не его id (боевой путь передаёт getExternalChat(chatId).name).
  await page.getByTestId('external-prompt-target').click();
  // Пикер — тот же каталог: полки «Чаты / Агенты», поиск и панель чата.
  await expect(page.getByTestId('catalog-tab-chats')).toBeVisible();
  await expect(page.getByTestId('chat-picker-list')).toBeVisible();
  await page.getByTestId('prompt-target-chat-deepseek').click();

  await expect(preview).toContainText('ПРАВИЛО DeepSeek');
});

test('чат «нужен прокси» виден, объяснён и открывается ссылкой из панели', async ({ page }) => {
  await openPromptWorkshop(page);

  await page.getByTestId('external-prompt-target').click();

  // Поиск ищет по имени, стране и заметке: чат доступен и без прокси-подсказки.
  await page.getByTestId('chat-picker-input').fill('ChatGPT');

  const row = page.getByTestId('chat-picker-row-chatgpt');
  await expect(row).toBeVisible();
  await expect(row).toContainText('нужен прокси');

  // Панель объясняет, что это за чат и что в него копировать.
  await row.hover();
  const detail = page.getByTestId('chat-picker-detail');
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('нужен прокси');
  await expect(detail).toContainText('Копировать');
  await expect(detail.getByTestId('chat-picker-open-chat')).toHaveAttribute(
    'href',
    /chat\.openai\.com/
  );
});

test('предупреждает об опечатке в плейсхолдере и не теряет черновик при смене цели', async ({
  page,
}) => {
  await openPromptWorkshop(page);

  const textarea = page.getByTestId('external-template-textarea');
  const warning = page.getByTestId('unknown-placeholders-warning');

  await textarea.fill('{{User}} {{user}}');

  await expect(warning).toBeVisible();
  await expect(warning).toContainText('{{User}}');

  // Черновик живёт пер-цель: переключение «Шаблон для» не сбрасывает правку.
  await page.getByTestId('external-prompt-target').click();
  await page.getByTestId('prompt-target-chat-deepseek').click();
  // Даём выпадающему списку закрыться до повторного открытия: иначе
  // параллельный прогон может поймать анимацию закрытия и не увидеть меню.
  await expect(page.getByTestId('prompt-target-chat-deepseek')).toBeHidden();
  await page.getByTestId('external-prompt-target').click();
  await page.getByTestId('prompt-target-global').click();

  await expect(textarea).toHaveValue('{{User}} {{user}}');
  await expect(warning).toBeVisible();
});

test('пресет заменяет обёртку, а JSON-агент помечает превью бейджем', async ({ page }) => {
  await seedBook(page, BOOK_WITH_EXTERNAL_STAGE);
  await openPromptWorkshop(page);

  const textarea = page.getByTestId('external-template-textarea');
  const preview = page.getByTestId('external-template-preview');

  // Пресет — это готовая обёртка: он подставляется в черновик и сразу меняет превью.
  await page.getByRole('button', { name: 'Компактный' }).click();
  await expect(textarea).toHaveValue('{{system}}\n\n---\n\n{{user}}');
  await expect(preview).not.toContainText('[ИНСТРУКЦИЯ ДЛЯ АССИСТЕНТА]');

  // Превью собирается на открытой книге: аналитический агент отдаёт JSON,
  // поэтому в шапке превью появляется соответствующий бейдж.
  await page.getByTestId('external-preview-agent').click();
  await page.getByRole('option', { name: /Хранитель мира/ }).click();
  await expect(page.getByText('JSON-ответ')).toBeVisible();
});

test('промпт идей редактируется, а незнакомый плейсхолдер подсвечивается', async ({ page }) => {
  await openPromptWorkshop(page);
  await page.getByRole('button', { name: 'Промпт идей' }).click();

  const textarea = page.getByTestId('brief-template-textarea');
  const preview = page.getByTestId('brief-template-preview');

  await expect(textarea).toHaveValue(/проработать идею книги/);
  await expect(preview).toContainText('проработать идею книги');

  await textarea.fill('Придумай замысел: {{title}} {{Title}}');
  await expect(page.getByTestId('brief-unknown-placeholders-warning')).toContainText('{{Title}}');
  await expect(preview).toContainText('Придумай замысел');

  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByText('Не сохранено')).toHaveCount(0);
});

test('промпт стиля правится и сохраняется', async ({ page }) => {
  await openPromptWorkshop(page);
  await page.getByRole('button', { name: 'Промпт стиля' }).click();

  const textarea = page.getByTestId('style-template-textarea');
  const preview = page.getByTestId('style-template-preview');

  // Дефолт говорит о манере: каталога авторов нет, имя автора вводит пользователь.
  await expect(textarea).toHaveValue(/структурный профиль манеры письма/);
  await expect(preview).toContainText('структурный профиль манеры письма');

  await textarea.fill('Опиши стиль: {{name}}');
  await expect(preview).toContainText('Опиши стиль');

  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByText('Не сохранено')).toHaveCount(0);
});

test('проверка разбора показывает JSON и сообщает об ошибке строгого формата', async ({ page }) => {
  await openPromptWorkshop(page);
  await page.getByRole('button', { name: 'Проверка разбора' }).click();

  const input = page.getByTestId('parse-sandbox-input');

  await input.fill('{"score": 90, "issues": []}');
  await expect(page.getByTestId('parse-sandbox-json')).toContainText('"score": 90');

  // Строгий JSON не терпит прозы: показываем понятную ошибку, а не пустоту.
  await page.getByTestId('parse-sandbox-format').click();
  await page.getByRole('option', { name: 'JSON (строгий объект)' }).click();
  await input.fill('не JSON вовсе');
  await expect(page.getByTestId('parse-sandbox-error')).toBeVisible();
});

test('«Настроить обёртку» из пайплайнов открывает мастерскую на агенте этапа', async ({
  page,
}) => {
  await seedBook(page, BOOK_WITH_EXTERNAL_STAGE);
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoApp(page);
  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-advanced').click();
  await page.getByRole('tab', { name: 'Сценарии работы' }).click();
  await expect(page.getByRole('tab', { name: 'Сценарии работы' })).toHaveAttribute('aria-selected', 'true');

  // Этап «Мир» идёт через внешний чат: у него есть обратная ссылка в мастерскую.
  await page.getByTestId('pipelines-configure-wrapper-world').click();

  await expect(page.getByRole('tab', { name: 'Промпт-мастерская' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Обёртка этапа' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  // Цель — агент этого этапа, а не глобальный шаблон по умолчанию.
  await expect(page.getByTestId('external-prompt-target')).toContainText('Хранитель мира');
  await expect(page.getByTestId('external-template-textarea')).toBeVisible();
});

test('секция «Где используется» показывает внешний этап и ведёт в пайплайны', async ({ page }) => {
  await seedBook(page, BOOK_WITH_EXTERNAL_STAGE);
  await openPromptWorkshop(page);

  const usage = page.getByTestId('external-stage-usage');
  await expect(usage).toHaveCount(1);
  await expect(usage).toContainText('Мир');
  await expect(usage).toContainText('Хранитель мира');
  await expect(usage).toContainText('DeepSeek');

  await page.getByRole('button', { name: /Открыть в пайплайнах/ }).click();
  await expect(page.getByRole('tab', { name: 'Сценарии работы' })).toHaveAttribute('aria-selected', 'true');
});
