import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { makePipeline, makeStage } from '../src/test/factories';

/**
 * Окно пайплайна в верхней строке рабочей зоны.
 *
 * В строке ровно три шага — предыдущий, текущий, следующий. Всё остальное не
 * пропадает: полный список этапов открывает пиктограмма «▾» справа. Счётчиков
 * «…N» в строке больше нет — они дублировали этот вход и добавляли шум.
 *
 * Логика окна закреплена юнит-тестами (`utils/__tests__/pipelineWindow.test.ts`),
 * здесь проверяется то, что видит автор.
 */

/**
 * Пять этапов — тот случай, ради которого появилось окно: при трёх чипсах
 * проблема не видна. Пайплайн задаётся книге явно, чтобы спека не зависела от
 * набора этапов по умолчанию.
 */
const BOOK: BookFixture = {
  id: 'pipeline-window-book',
  title: 'Окно пайплайна',
  genre: 'Проза',
  synopsis: 'Книга для проверки окна пайплайна.',
  pipeline: makePipeline({
    id: 'pipeline-window-pipeline',
    name: 'Пять этапов',
    stages: [
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', label: 'План', icon: 'plan' }),
      makeStage({ id: 'text', agentId: 'writer', kind: 'prose', label: 'Текст', icon: 'pen' }),
      makeStage({
        id: 'critique',
        agentId: 'critic',
        kind: 'analysis',
        label: 'Критика',
        icon: 'message',
      }),
      makeStage({ id: 'revision', agentId: 'editor', kind: 'revision', label: 'Редактура', icon: 'wand' }),
      // «Мир» — последний этап пайплайна: инвариант пресетов, проверяет валидатор.
      makeStage({
        id: 'world',
        agentId: 'entityExtractor',
        kind: 'world',
        label: 'Мир',
        icon: 'globe',
      }),
    ],
  }),
  chapters: [
    // Пустая глава: ни один этап не выполнен, текущий — первый.
    { id: 'pw-ch-1', number: 1, title: 'Глава 1', plan: '', content: '' },
  ],
};

test('в строке только окно чипсов, без счётчиков «…N»', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Пять этапов; окно radius=1 вокруг первого (пустая глава) даёт два чипса.
  // Считаем по `data-chip-id`: текущий чипс — это кнопка запуска со своим
  // `data-testid="action-bar-primary"`, но чипсом он быть не перестаёт.
  const chips = page.locator('[data-chip-id]');
  await expect(chips).toHaveCount(2);
  await expect(chips.nth(0)).toHaveAttribute('data-chip-id', 'plan');
  await expect(chips.nth(0)).toHaveAttribute('data-testid', 'action-bar-primary');
  await expect(chips.nth(1)).toHaveAttribute('data-chip-id', 'text');
  await expect(chips.nth(1)).toHaveAttribute('data-testid', 'pipeline-stage-chip-text');

  // Счётчиков скрытых этапов больше нет ни слева, ни справа.
  await expect(page.getByTestId('pipeline-hidden-before')).toHaveCount(0);
  await expect(page.getByTestId('pipeline-hidden-after')).toHaveCount(0);
});

test('«▾» открывает полный список этапов', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('pipeline-stage-list').click();

  // Все пять этапов, включая скрытые из окна чипсов.
  await expect(page.getByTestId('pipeline-stage-option-plan')).toBeVisible();
  await expect(page.getByTestId('pipeline-stage-option-text')).toBeVisible();
  await expect(page.getByTestId('pipeline-stage-option-critique')).toBeVisible();
  await expect(page.getByTestId('pipeline-stage-option-revision')).toBeVisible();
  await expect(page.getByTestId('pipeline-stage-option-world')).toBeVisible();

  // Третья группа: служебные этапы видны там же, но выбора не требуют —
  // статус читается по провенансу документа (паспорт главы ещё не собран).
  await expect(page.getByText('Служебные · авто')).toBeVisible();
  const passport = page.getByTestId('pipeline-service-stage-chapterMeta');
  await expect(passport).toContainText('Паспорт главы');
  await expect(passport).toHaveAttribute('aria-label', /нет провенанса/);
});

test('строка действий 48px, правый кластер одной высоты с чипсами', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const height = await page
    .getByTestId('action-bar')
    .evaluate(element => element.getBoundingClientRect().height);

  expect(Math.round(height)).toBe(48);

  // 28px у всех контролов строки: чипс пайплайна, сегмент канала, иконочная
  // кнопка прогона, текущий чипс-запуск и «…». Разноростная строка читалась бы
  // как отдельная, более крупная панель.
  const chipHeight = await page
    .locator('[data-chip-id]')
    .first()
    .evaluate(element => element.getBoundingClientRect().height);

  for (const testId of [
    'stage-channel-switch',
    'action-bar-continuous',
    'action-bar-primary',
    'action-bar-menu',
  ]) {
    const controlHeight = await page
      .getByTestId(testId)
      .evaluate(element => element.getBoundingClientRect().height);
    expect(Math.round(controlHeight), `${testId}: высота не равна чипсу пайплайна`).toBe(
      Math.round(chipHeight)
    );
  }
});
