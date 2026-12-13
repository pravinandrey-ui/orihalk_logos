import { expect, test } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import { makeBook, makeChapter, makePipeline, makeStage } from '../src/test/factories';

/**
 * Предпросмотр ответа внешнего чата.
 *
 * Воронка диалога: промпт (1) → чат (2) → ответ (3). Как только вставлен текст,
 * приложение разбирает его и показывает «Предпросмотр» — прозу без служебных
 * блоков и ошибку разбора, если ответ не читается. Кнопки «Применить» гаснут,
 * пока разбор не удался.
 *
 * Предпросмотр вынесен в отдельный компонент (`ExternalResponsePreview`),
 * поэтому тест держит его границу: текст ответа доезжает до панели и делает
 * применение доступным.
 */

const BOOK = makeBook({
  id: 'response-preview-book',
  title: 'Предпросмотр ответа',
  genre: 'Фэнтези',
  synopsis: 'Глава пишется во внешнем чате: ответ вставляем вручную.',
  pipeline: makePipeline({
    id: 'response-preview-pipeline',
    name: 'Проза в чате',
    stages: [
      makeStage({
        id: 'text',
        agentId: 'writer',
        label: 'Текст',
        icon: 'pen',
        mode: 'external',
        externalChatId: 'kimi',
      }),
    ],
  }),
  chapters: [
    makeChapter({
      id: 'rp-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена: город под дождём.',
    }),
  ],
});

/** Короткая проза: `previewText` режет предпросмотр по 300 символам. */
const PROSE = 'Утро началось с дождя, и город казался вымытым до костей.';

test('ответ из внешнего чата разбирается в предпросмотре', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Вход во внешний чат один — канал «Чат» в строке действий плюс главная
  // кнопка: пункт меню «…» удалён, у одного действия не бывает двух входов.
  await page.getByTestId('stage-channel-external').click();
  await page.getByTestId('action-bar-primary').click();

  // Автор видит, что промпт уйдёт в сторонний сервис вместе с контекстом.
  await expect(page.getByTestId('external-prompt-privacy')).toContainText('уйдёт в выбранный внешний чат');

  const response = page.getByPlaceholder('Вставьте сюда ответ из чата…');
  await expect(response).toBeVisible();
  await response.fill(PROSE);

  const preview = page.getByTestId('external-response-preview');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText(PROSE);
  await expect(preview).toContainText('Предпросмотр');

  // Разбор удался — применение ответа доступно.
  await expect(page.getByRole('button', { name: 'Применить', exact: true })).toBeEnabled();
});
