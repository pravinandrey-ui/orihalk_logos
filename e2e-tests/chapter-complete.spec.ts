import { expect, test } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import { makeBook, makeChapter, makePipeline, makeStage } from '../src/test/factories';

/**
 * «Глава завершена» вместо возврата к «Плану».
 *
 * Пока правило «текущий этап» возвращало первый этап при закрытом пайплайне,
 * строка действий после «Ревизии» снова предлагала «Запустить «План»» — то есть
 * главная кнопка звала переписать уже готовую главу. Теперь, когда все
 * выполняемые этапы закрыты, главного действия нет: на его месте статус-чипс
 * `action-bar-chapter-done`, а повторный запуск закрытого этапа — явный выбор
 * автора с подтверждением (`stageRerunConfirm`).
 *
 * Проверяется без API-ключа: до подтверждения запрос не уходит вообще.
 */

/** План и текст написаны → оба этапа пайплайна закрыты. */
const DONE_BOOK = makeBook({
  id: 'chapter-complete',
  title: 'Глава завершена',
  synopsis: 'Все выполняемые этапы закрыты: главного действия у строки нет.',
  pipeline: makePipeline({
    id: 'chapter-complete-pipeline',
    name: 'План и текст',
    stages: [
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', label: 'План', icon: 'plan' }),
      makeStage({ id: 'text', agentId: 'writer', kind: 'prose', label: 'Текст', icon: 'pen' }),
    ],
  }),
  chapters: [
    makeChapter({
      id: 'cc-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Готовый текст первой главы.',
    }),
  ],
});

test('на закрытой главе главной кнопки нет — есть статус «Глава завершена»', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, DONE_BOOK);
  await gotoApp(page);

  await expect(page.getByTestId('action-bar-primary')).toHaveCount(0);
  const done = page.getByTestId('action-bar-chapter-done');
  await expect(done).toBeVisible();
  await expect(done).toHaveAttribute('role', 'status');
  await expect(done).toContainText('Глава завершена · 2 из 2');
});

test('повторный запуск закрытого этапа спрашивает подтверждение, «Отмена» ничего не меняет', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, DONE_BOOK);
  await gotoApp(page);

  // Закрытый этап выбирается только навигацией: клик делает его текущим,
  // и тогда у строки снова появляется главное действие.
  await page.getByTestId('pipeline-stage-list').click();
  await page.getByTestId('pipeline-stage-option-plan').click();
  await page.mouse.move(0, 0);

  const cta = page.getByTestId('action-bar-primary');
  await expect(cta).toHaveAttribute('aria-label', 'Запустить «План»');

  await cta.click();
  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('План будет перезаписан ответом модели');

  await page.getByTestId('confirm-dialog-cancel').click();
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
  // Отказ = не запускаем: запроса нет, план прежний.
  await expect(page.getByTestId('api-activity-overlay')).toHaveCount(0);
});

test('Cmd/Ctrl+Enter на закрытой главе объясняет, а не запускает «План»', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, DONE_BOOK);
  await gotoApp(page);

  await page.getByTestId('action-bar-chapter-done').click();
  await page.keyboard.press('Control+Enter');

  await expect(page.getByText(/Все этапы главы выполнены/)).toBeVisible();
  await expect(page.getByTestId('api-activity-overlay')).toHaveCount(0);
});
