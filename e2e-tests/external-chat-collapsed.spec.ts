import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import type { Pipeline } from '../src/types/pipeline';

/**
 * «Внешний чат»: свёрнутый список чатов — ровно две рекомендации и кнопка
 * «Показать все (N)». Именно так теперь выглядит выбор чата везде (диалог
 * внешнего чата, «Пайплайны», мастера), поэтому проверяем общий компонент
 * `ExternalChatCards` на живом диалоге.
 *
 * Вход в диалог — сегмент «Чат» и главная кнопка: отдельной иконочной кнопки
 * внешнего промпта в строке действий больше нет (её место занял сегмент канала),
 * а пункт меню спрятан в экспертном режиме.
 */

const EXTERNAL_PIPELINE: Pipeline = {
  id: 'pipeline-collapsed-chats',
  name: 'Полный прогон',
  stages: [
    {
      id: 'text',
      agentId: 'writer',
      kind: 'prose',
      label: 'Текст главы',
      icon: 'pen',
      enabled: true,
      mode: 'external',
      externalChatId: 'deepseek',
    },
  ],
};

const BOOK: BookFixture = {
  id: 'collapsed-chats-book-1',
  title: 'Свет над водой',
  genre: 'Мистика',
  synopsis: 'Повесть для проверки свёрнутого списка чатов.',
  pipeline: EXTERNAL_PIPELINE,
  chapters: [
    {
      id: 'collapsed-chats-ch-1',
      number: 1,
      title: 'Глава 1: Огонь',
      plan: 'Смотритель зажигает маяк.',
      content: 'Ветер нёс запах соли и дыма.',
    },
  ],
};

test('свёрнутый список чатов показывает два чата и раскрывается в полный', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('stage-channel-external').click();
  // Глава закрыта (этап один и он выполнен), поэтому главного действия в строке
  // нет: сначала выбираем этап — своим чипсом или через «▾», — и уже выбранный
  // этап становится главной кнопкой. Вход в запуск остаётся один.
  await page.getByTestId('pipeline-stage-chip-text').click();
  await page.getByTestId('action-bar-primary').click();

  // Диалог открылся: шапка называет агента, а не просто «Внешний чат». Имя —
  // только по-русски: латинская скобка «(Writer)» уезжала в заголовок диалога и
  // в плейсхолдер `{{agentName}}` шаблона обёртки.
  const title = page.getByText('Внешний чат: Мастер прозы', { exact: true });
  await expect(title).toBeVisible();
  await expect(title).not.toHaveText(/[A-Za-z]/);

  // Справочник чатов свёрнут по умолчанию (он перестал быть шагом воронки), и
  // до раскрытия его карточки имеют нулевую высоту — кликать по ним нечего.
  await page.getByRole('button', { name: /Справочник чатов для/ }).click();

  const collapsedList = page.getByTestId('external-chat-cards-collapsed');
  await expect(collapsedList).toBeVisible();
  // Выбранный чат (`deepseek`) входит в рекомендации писателя — значит ровно две
  // карточки, а не «две плюс текущая».
  await expect(collapsedList.getByTestId('external-chat-card')).toHaveCount(2);

  const toggle = page.getByTestId('external-chat-cards-toggle');
  await expect(toggle).toContainText('Показать все (');

  await toggle.click();

  // «Показать все» раскрывает весь каталог, свёрнутого блока больше нет.
  await expect(page.getByTestId('external-chat-cards-collapsed')).toHaveCount(0);
  await expect(toggle).toContainText('Свернуть');
  expect(await page.getByTestId('external-chat-card').count()).toBeGreaterThan(2);

  // Сворачиваем обратно: снова ровно две карточки.
  await toggle.click();
  await expect(page.getByTestId('external-chat-cards-collapsed')).toBeVisible();
  await expect(
    page.getByTestId('external-chat-cards-collapsed').getByTestId('external-chat-card')
  ).toHaveCount(2);
});
