import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook } from './fixtures/book';
import { makeBook, makeChapter, makePipeline, makeStage } from '../src/test/factories';

/**
 * Один запуск этапа.
 *
 * Текущий этап — это и статус, и главное действие строки: его чипс носит
 * `data-testid="action-bar-primary"` и доступное имя «Запустить «Мир»» /
 * «Написать текст». Остальные чипсы — только навигация, запуска в них нет.
 * Внешний чат — не отдельный пункт меню, а канал сессии (`Пайплайн | API | Чат`):
 * он решает, куда уйдёт нажатие главной кнопки.
 *
 * Всё это проверяется без API-ключа: выбор этапа и внешний чат бесплатны.
 */

/** План написан, текста нет → текущий этап — проза. */
const PROSE_BOOK = makeBook({
  id: 'stage-launch-prose',
  title: 'Голос текущего этапа',
  chapters: [
    makeChapter({ id: 'sl-ch-1', number: 1, title: 'Пролог', plan: 'Вводная сцена.' }),
  ],
});

/**
 * План и текст написаны → текущий этап — «Критика» (третий этап пайплайна,
 * выполняется во внешнем чате: чат бесплатен, ключ API тесту не нужен).
 */
const DRAFTED_BOOK = makeBook({
  id: 'stage-launch-drafted',
  title: 'Мир после текста',
  synopsis: 'Книга с готовой главой: текущий этап — критика во внешнем чате.',
  pipeline: makePipeline({
    id: 'stage-launch-pipeline',
    name: 'Текст и критика',
    stages: [
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', label: 'План', icon: 'plan' }),
      makeStage({ id: 'text', agentId: 'writer', label: 'Текст', icon: 'pen' }),
      makeStage({
        id: 'critique',
        agentId: 'critic',
        kind: 'analysis',
        label: 'Критика',
        icon: 'star',
        mode: 'external',
        externalChatId: 'kimi',
      }),
    ],
  }),
  chapters: [
    makeChapter({
      id: 'sl-ch-2',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Текст первой главы, по которому работает критик.',
    }),
  ],
});

test('подпись главного действия следует за выбранным этапом и не запускает запрос', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, PROSE_BOOK);
  await gotoApp(page);

  const cta = page.getByTestId('action-bar-primary');
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAttribute('aria-label', 'Написать текст');

  // Выбор этапа в списке «▼» — навигация: подпись меняется, запрос не идёт.
  await selectStage(page, 'world');

  await expect(cta).toHaveAttribute('aria-label', 'Запустить «Мир»');
  // «Мир» работает по тексту главы, а его ещё нет — кнопка гаснет с пояснением.
  await expect(cta).toBeDisabled();
  await expect(page.getByTestId('api-activity-overlay')).toHaveCount(0);
});

test('текущий чипс — главная кнопка, остальные только навигация', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, DRAFTED_BOOK);
  await gotoApp(page);

  // Текущий этап — «Критика»: он и есть кнопка запуска.
  const current = page.locator('[data-chip-id="critique"]');
  await expect(current).toHaveAttribute('data-testid', 'action-bar-primary');
  await expect(current).toHaveAttribute('aria-current', 'step');
  await expect(current).toHaveAttribute('aria-label', 'Запустить «Критика»');

  // Пройденный «Текст» — чипс-навигация: свой testid, без роли запуска.
  // Соседи текущего этапа — единственные чипсы в строке (окно «предыдущий —
  // текущий — следующий»); остальные этапы открывает «▾».
  const done = page.locator('[data-chip-id="text"]');
  await expect(done).toHaveAttribute('data-testid', 'pipeline-stage-chip-text');
  await expect(done).toHaveAttribute('aria-label', 'Текст: выполнен');

  // Сегмент канала — выбор сессии: по умолчанию он «Пайплайн», а провенанс
  // этапа (внешний чат) виден в списке «▾» и в тултипе чипса. Внутри чипса
  // бейджа нет.
  await expect(page.getByTestId('stage-channel-pipeline')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
});

test('чипс этапа — навигация: меняет главное действие и не запускает запрос', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, PROSE_BOOK);
  await gotoApp(page);

  const cta = page.getByTestId('action-bar-primary');
  await expect(page.locator('[data-chip-id="text"]')).toHaveAttribute('aria-current', 'step');

  // Соседний этап полного контура — «Критика», а «Мир» за пределами окна.
  await page.locator('[data-chip-id="critique"]').click();

  await expect(page.locator('[data-chip-id="critique"]')).toHaveAttribute('aria-current', 'step');
  await expect(page.getByTestId('pipeline-current-stage')).toContainText('Критика');
  await expect(cta).toHaveAttribute('aria-label', 'Запустить «Критика»');
  await expect(page.getByTestId('api-activity-overlay')).toHaveCount(0);
});

/** Выбрать этап в списке «▼» степпера (навигация, без запуска). */
async function selectStage(page: Page, stageId: string): Promise<void> {
  await page.getByTestId('pipeline-stage-list').click();
  const option = page.getByTestId(`pipeline-stage-option-${stageId}`);
  await expect(option).toBeVisible();
  await option.click();
  // Уводим указатель с триггера: его тултип не должен висеть над строкой,
  // пока тест открывает меню «…».
  await page.mouse.move(0, 0);
}

test('канал «Чат» открывает текущий этап во внешнем диалоге', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, DRAFTED_BOOK);
  await gotoApp(page);

  // Внешний чат — канал сессии: второе место «открыть этап в чате» удалено из
  // меню «…», иначе у одного действия было бы два входа.
  await page.getByTestId('stage-channel-external').click();
  await page.getByTestId('action-bar-primary').click();

  // Текущий — «Критика» (план и текст выполнены). Правило выбора «этап из
  // степпера побеждает первый невыполненный» покрыто юнит-тестом
  // `pipelineCurrentStage.test.ts`.
  await expect(page.getByText('Внешний чат: Литературный критик')).toBeVisible();
});
