import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import type { Pipeline, PipelineStage } from '../src/types/pipeline';
import { BUILTIN_PIPELINES } from '../src/data/pipelines';

/**
 * Вопрос «Вы повлияли на мир?» при уходе из окна написания.
 *
 * Правило одно на всё приложение, но зависит от контура книги: в обычном режиме
 * «Мир» — этап пайплайна, и уход без него оставил бы правку вне канона; в контуре
 * «Я пишу сам» Хранитель мира такой же помощник, как критик и бета, поэтому
 * вопроса нет вовсе. Второе правило — вопрос задаётся не чаще одного раза на
 * главу за сессию: ответ «нет» обязан что-то значить, иначе это не забота, а
 * допрос.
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
      stage('world', 'entityExtractor', 'world', 'Мир', 'globe'),
    ],
  } as Pipeline);

/** Обычный контур: проза есть, значит «Мир» — обязанность прогона. */
const PROSE_STAGES: PipelineStage[] = [
  stage('plan', 'outliner', 'plan', 'План', 'plan'),
  stage('text', 'writer', 'prose', 'Текст', 'pen'),
  stage('world', 'entityExtractor', 'world', 'Мир', 'globe'),
];

/**
 * Книга с «отставшей» Библией: текст новее последнего обновления, поэтому
 * `isChapterActualized` ложно — ровно то состояние, в котором приложение и
 * задаёт вопрос.
 */
function bookWithStaleBible(id: string, pipeline: Pipeline): BookFixture {
  return {
    id,
    title: 'Пишу сам',
    genre: 'Проза',
    synopsis: 'Книга для проверки вопроса о мире.',
    bibleUpdatedAt: 1_000,
    pipeline,
    chapters: [
      {
        id: `${id}-ch-1`,
        number: 1,
        title: 'Порт',
        plan: 'Вечер в порту.',
        content: 'Тихий вечер в порту. Чайки кричали над водой.',
        contentUpdatedAt: 2_000,
      },
    ],
  };
}

test('контур «Я пишу сам»: уход из зоны не спрашивает про мир', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, bookWithStaleBible('world-impact-assist', ASSIST));
  await gotoApp(page);

  // Глава с текстом и отставшей Библией: в ручном контуре это «Готово» плюс
  // отдельная отметка «мир не учтён» — факт остаётся видимым, но не становится
  // состоянием главы.
  await expect(page.getByTestId('chapter-status')).toHaveAttribute('data-status', 'done');
  await expect(page.getByTestId('chapter-world-pending')).toBeVisible();

  const nav = page.getByTestId('app-nav-desktop');
  await nav.getByTestId('app-tab-bible').click();

  // Вопроса нет: «Мир» здесь помощник, а не этап, который обязан закрыться.
  await expect(page.getByTestId('world-impact-confirm')).toHaveCount(0);
  // Уход состоялся — вкладка сменилась, а не осталась прежней из-за ожидания ответа.
  await expect(nav.getByTestId('app-tab-bible')).toHaveAttribute('aria-current', 'page');
});

test('обычный контур: вопрос один раз на главу, «нет» больше не спрашивает', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    ...bookWithStaleBible('world-impact-prose', {
      id: 'prose-e2e',
      name: 'План и текст',
      stages: PROSE_STAGES.map(item => ({ ...item, enabled: true })),
    }),
  });
  await gotoApp(page);

  const nav = page.getByTestId('app-nav-desktop');

  // Текст есть — «Готово»; незакрытый «Мир» едет отдельной отметкой. Вопрос
  // про мир при уходе остаётся: свежесть Библии всё ещё видна и важна.
  await expect(page.getByTestId('chapter-status')).toHaveAttribute('data-status', 'done');
  await expect(page.getByTestId('chapter-world-pending')).toBeVisible();

  // Первый уход: глава не учтена в Библии — приложение обязано спросить.
  await nav.getByTestId('app-tab-bible').click();
  await expect(page.getByTestId('world-impact-confirm')).toBeVisible();
  await page.getByTestId('world-impact-decline').click();
  await expect(nav.getByTestId('app-tab-bible')).toHaveAttribute('aria-current', 'page');

  // Возвращаемся в зону и уходим снова: ответ «нет» действует на главу, а не на
  // один клик, поэтому второго вопроса нет.
  await nav.getByTestId('app-tab-workspace').click();
  await expect(nav.getByTestId('app-tab-workspace')).toHaveAttribute('aria-current', 'page');

  await nav.getByTestId('app-tab-bible').click();
  await expect(page.getByTestId('world-impact-confirm')).toHaveCount(0);
  await expect(nav.getByTestId('app-tab-bible')).toHaveAttribute('aria-current', 'page');
});

test('лёгкий режим: про мир при уходе не спрашивают и отметку не показывают', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    window.localStorage.setItem('orichalc-logos-interface-complexity-v1', 'light');
  });
  await seedBook(page, {
    ...bookWithStaleBible('world-impact-light', {
      id: 'prose-light',
      name: 'План и текст',
      stages: PROSE_STAGES.map(item => ({ ...item, enabled: true })),
    }),
  });
  await gotoApp(page);

  await expect(page.getByTestId('chapter-world-pending')).toHaveCount(0);

  const nav = page.getByTestId('app-nav-desktop');
  await nav.getByTestId('app-tab-bible').click();
  await expect(page.getByTestId('world-impact-confirm')).toHaveCount(0);
  await expect(nav.getByTestId('app-tab-bible')).toHaveAttribute('aria-current', 'page');
});
