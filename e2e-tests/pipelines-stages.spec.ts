import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * «Пайплайны»: этап читается шагом последовательности.
 *
 * Три вещи, которые раньше приходилось угадывать: где шаг в цепочке (номер),
 * участвует ли он в прогоне (приглушение и подпись), и где искать «Иконку»
 * (её больше нет — глиф выводится из типа). «Здоровье пайплайна» стоит **под**
 * этапами, поэтому правка этапа не двигает список.
 */

const BOOK: BookFixture = {
  id: 'pipelines-stages-book',
  title: 'Счёт шагов',
  genre: 'Проза',
  synopsis: 'Книга для проверки нумерации этапов и выключенного шага.',
  // «Мир» раньше ревизии: панель здоровья обязана появиться, чтобы проверить
  // её место в раскладке.
  pipeline: {
    id: 'pipelines-stages-contour',
    name: 'Контур правок',
    stages: [
      { id: 'plan', agentId: 'outliner', kind: 'plan', label: 'План', icon: 'plan', enabled: true },
      {
        id: 'critique',
        agentId: 'critic',
        kind: 'analysis',
        label: 'Критика',
        icon: 'star',
        enabled: false,
      },
      { id: 'world', agentId: 'entityExtractor', kind: 'world', label: 'Мир', icon: 'globe', enabled: true },
      {
        id: 'revision',
        agentId: 'reviser',
        kind: 'revision',
        label: 'Ревизия',
        icon: 'wand',
        enabled: true,
      },
    ],
  },
  chapters: [
    {
      id: 'pipelines-stages-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Первый абзац главы.',
    },
  ],
};

async function openPipelines(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enableExpertMode(page);
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Пайплайны' }).click();
  await expect(page.getByTestId('pipeline-stage-plan')).toBeVisible({ timeout: 30_000 });
}

test('этап — шаг последовательности: номер, выключенный шаг и место здоровья', async ({
  page,
}) => {
  await openPipelines(page);

  // Номер шага виден в шапке карточки, а доступное имя называет место в цепочке.
  const first = page.getByTestId('pipeline-stage-plan');
  await expect(first).toHaveAttribute('aria-label', 'Этап 1 из 4: План');
  await expect(first.getByText('1', { exact: true })).toBeVisible();

  // Выключенный этап помечен пунктиром и пометкой строкой: пять одинаковых
  // карточек больше не читаются как пять работающих шагов, а текст его полей
  // остаётся читаемым (раньше карточка гасилась целиком через `opacity`).
  const disabled = page.getByTestId('pipeline-stage-critique');
  await expect(disabled).toHaveAttribute('data-enabled', 'false');
  await expect(disabled).toContainText('Этап выключен — в прогоне не участвует');
  await expect(disabled).toHaveCSS('border-top-style', 'dashed');

  // Поля «Иконка» больше нет: глиф выводится из типа этапа.
  await expect(page.getByTestId('stage-field-icon')).toHaveCount(0);
  await expect(page.getByText('Иконка', { exact: true })).toHaveCount(0);

  // Здоровье пайплайна стоит ниже последнего этапа, а не над списком.
  const health = page.getByTestId('pipeline-health');
  await expect(health).toBeVisible();
  const healthBox = await health.boundingBox();
  const lastBox = await page.getByTestId('pipeline-stage-revision').boundingBox();
  expect(healthBox).not.toBeNull();
  expect(lastBox).not.toBeNull();
  expect(healthBox!.y).toBeGreaterThan(lastBox!.y + lastBox!.height - 1);
});
