import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import type { Pipeline, PipelineStage } from '../src/types/pipeline';
import { BUILTIN_PIPELINES } from '../src/data/pipelines';

/**
 * Контур «Я пишу сам» (`assist`): главу пишет автор, агенты только советуют.
 *
 * Пресет не содержит этапа прозы вовсе — и это не «Текст выключен», а другой
 * состав пайплайна. Поэтому проверяем три вещи, которые легко сломать:
 * чипсы помощников на месте, «Текста» среди них нет, а «Непрерывная генерация»
 * честно недоступна с подписью (прогонять по главам нечего).
 */

const stage = (
  id: string,
  agentId: string,
  kind: PipelineStage['kind'],
  label: string,
  icon: PipelineStage['icon']
): PipelineStage => ({ id, agentId, kind, label, icon, enabled: true });

/** Пресет берём из реестра приложения: тест не должен расходиться с продуктом. */
const ASSIST: Pipeline =
  BUILTIN_PIPELINES.find(pipeline => pipeline.id === 'assist') ??
  ({
    id: 'assist',
    name: 'Я пишу сам',
    stages: [
      stage('plan', 'outliner', 'plan', 'План', 'plan'),
      stage('continuity', 'continuityChecker', 'analysis', 'Непрерывность', 'shield'),
      stage('beta', 'betaReader', 'analysis', 'Бета-отзыв', 'message'),
      stage('critique', 'critic', 'analysis', 'Критика', 'star'),
      stage('world', 'entityExtractor', 'world', 'Мир', 'globe'),
    ],
  } as Pipeline);

const BOOK: BookFixture = {
  id: 'assist-book',
  title: 'Пишу сам',
  genre: 'Проза',
  synopsis: 'Книга для проверки контура помощников.',
  chapters: [
    {
      id: 'assist-ch-1',
      number: 1,
      title: 'Порт',
      plan: 'Вечер в порту.',
      content: 'Тихий вечер в порту. Чайки кричали над водой.',
    },
  ],
  pipeline: {
    id: 'assist-e2e',
    name: 'Я пишу сам',
    stages: ASSIST.stages.map(item => ({ ...item, enabled: true })),
  },
};

test('контур «Я пишу сам»: помощники вместо «Текста», прогон недоступен', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Бейдж режима: без него автор не понимает, почему нет кнопки «написать главу».
  await expect(page.getByTestId('assist-mode-badge')).toBeVisible();

  // Состав этапов — помощники. В строке живёт окно «текущий ± 1», поэтому
  // ближние чипсы проверяем здесь, а дальние — в полном списке этапов.
  await expect(page.locator('[data-chip-id="plan"]')).toBeVisible();
  await expect(page.locator('[data-chip-id="continuity"]')).toBeVisible();
  await expect(page.locator('[data-chip-id="beta"]')).toBeVisible();
  await expect(page.locator('[data-chip-id="text"]')).toHaveCount(0);

  // Полный список: «Критика» и «Мир» на месте, «Текста» нет вовсе — это и есть
  // контур помощников, а не «Текст выключен».
  await page.getByTestId('pipeline-stage-list').click();
  await expect(page.getByTestId('pipeline-stage-option-critique')).toBeVisible();
  await expect(page.getByTestId('pipeline-stage-option-world')).toBeVisible();
  await expect(page.getByTestId('pipeline-stage-option-text')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Главная кнопка следует текущему этапу — её подпись не «Написать текст».
  const primary = page.getByTestId('action-bar-primary');
  await expect(primary).toBeVisible();
  await expect(primary).not.toHaveAttribute('aria-label', /Написать/);

  // Непрерывная генерация недоступна и объясняет почему.
  const continuous = page.getByTestId('action-bar-continuous');
  await expect(continuous).toBeDisabled();
  await expect(continuous).toHaveAttribute('title', /прогонять по главам нечего/);
});

test('пустая глава в контуре помощников предлагает «Проверить главу»', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    ...BOOK,
    id: 'assist-empty-book',
    chapters: [
      { id: 'assist-empty-ch-1', number: 1, title: 'Пустая глава', plan: '', content: '' },
    ],
  });
  await gotoApp(page);

  await expect(page.getByTestId('assist-empty-state')).toBeVisible();
  await expect(page.getByTestId('assist-empty-state')).toContainText(
    'помощники проверят её, когда текст появится'
  );
  await expect(page.getByTestId('assist-empty-run')).toHaveText('Проверить главу');
});
