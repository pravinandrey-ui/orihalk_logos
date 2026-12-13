import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import { gotoApp, registerStorageCleanup, seedBook, type BookFixture } from './fixtures/book';
import type { Pipeline } from '../src/types/pipeline';

/**
 * Инвариант верхней строки рабочей зоны.
 *
 * `ActionBar` — шапка редакторской колонки: `WorkspaceTopRow` рендерит её
 * inline, без портала. Шапки дерева, строки действий и правого раздела стоят на
 * одной горизонтали. Проверяем измерением `getBoundingClientRect()` с допуском
 * 0.5px, а не на глаз.
 *
 * Подсказка онбординга и баннер ошибки живут ПОД `ActionBar`, поэтому его линия
 * не сдвигается ни на первом запуске, ни при сбое агента.
 */

const BOOK: BookFixture = {
  id: 'chrome-book-1',
  title: 'Горизонт линий',
  genre: 'Мистический детектив',
  synopsis: 'Книга для проверки выравнивания верхних строк.',
  chapters: [
    {
      id: 'chrome-ch-1',
      number: 1,
      title: 'Глава 1: Пролог',
      plan: 'Вводная сцена.',
      content: 'Текст первой главы.',
    },
  ],
};

/**
 * Прогон без API: единственный этап — «Текст», глава 1 уже написана, поэтому
 * прогон сразу встаёт на паузе между главами. Нужен только для того, чтобы
 * полоса прогона заняла свой слот под колонками.
 */
const PROSE_PIPELINE: Pipeline = {
  id: 'pipeline-chrome',
  name: 'Только текст',
  stages: [
    {
      id: 'text',
      agentId: 'writer',
      kind: 'prose',
      label: 'Текст',
      icon: 'pen',
      enabled: true,
      mode: 'api',
    },
  ],
};

/** Книга для проверки низа колонок: первая глава написана, остаток — 2 главы. */
const RUN_BOOK: BookFixture = {
  id: 'chrome-run-book',
  title: 'Соляной горизонт',
  genre: 'Мистика',
  synopsis: 'Повесть о смотрителе, который перестал зажигать маяк.',
  pipeline: PROSE_PIPELINE,
  targetChapterCount: 3,
  chapters: [
    {
      id: 'chrome-run-ch-1',
      number: 1,
      title: 'Ночная смена',
      plan: 'Смотритель гасит свет и уходит в подвал.',
      content: 'Маяк включился сам, хотя смотритель спал.',
      summary: 'Маяк включился без смотрителя.',
    },
    { id: 'chrome-run-ch-2', number: 2, title: 'Пустой причал', plan: '', content: '' },
    { id: 'chrome-run-ch-3', number: 3, title: 'Соляная дорога', plan: '', content: '' },
  ],
};

/** Допуск сравнения: субпиксельные округления браузера. */
const TOLERANCE = 0.5;

/** Нижняя граница элемента в координатах окна. */
function bottomOf(page: Page, testId: string): Promise<number> {
  return page
    .getByTestId(testId)
    .evaluate(element => element.getBoundingClientRect().bottom as number);
}

async function expectOneLine(page: Page, testIds: string[]): Promise<void> {
  const bottoms: number[] = [];
  for (const testId of testIds) bottoms.push(await bottomOf(page, testId));
  const reference = bottoms[0];
  for (let index = 0; index < bottoms.length; index += 1) {
    expect(
      Math.abs(bottoms[index] - reference),
      `${testIds[index]} должен лежать на одной линии с ${testIds[0]} (${bottoms[index]} ≠ ${reference})`
    ).toBeLessThanOrEqual(TOLERANCE);
  }
}

/** Прямоугольник элемента в координатах окна. */
async function boxOf(page: Page, testId: string) {
  const box = await page.getByTestId(testId).boundingBox();
  expect(box, `${testId} должен быть виден`).not.toBeNull();
  return box!;
}

/** Кладёт ключ API до загрузки: с ним виден онбординг-подсказка. */
async function seedApiKey(page: Page): Promise<void> {
  // Фейковый ключ не должен остаться в preview: он включает «ключ настроен».
  registerStorageCleanup({ localKeys: [STORAGE_KEYS.apiKeys] });
  await page.addInitScript(key => {
    window.localStorage.setItem(key as string, JSON.stringify({ deepseek: 'sk-e2e-test' }));
  }, STORAGE_KEYS.apiKeys);
}

test('на 1440×900 шапка панели и строка действий стоят на одной линии', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const tree = await boxOf(page, 'chapter-tree-header');
  const bar = await boxOf(page, 'action-bar');

  // Одна строка: одинаковая высота и верх у шапки левой панели и действий.
  await expectOneLine(page, ['chapter-tree-header', 'action-bar']);
  expect(Math.abs(bar.y - tree.y), 'верх шапок совпадает').toBeLessThanOrEqual(TOLERANCE);
  expect(Math.abs(bar.height - tree.height), 'высота шапок совпадает').toBeLessThanOrEqual(
    TOLERANCE
  );
  // Колонки стыкуются без зазора: левая панель → редактор.
  expect(Math.abs(bar.x - (tree.x + tree.width))).toBeLessThanOrEqual(2);

  // Раздел контекста занимает ту же шапку и ту же колонку — линия не прыгает.
  await page.getByTestId('context-rail-plan').click();
  const context = await boxOf(page, 'context-section-header');
  await expectOneLine(page, ['context-section-header', 'action-bar']);
  expect(Math.abs(context.x - tree.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(context.width - tree.width)).toBeLessThanOrEqual(2);
});

test('на 1280×800 открытие раздела не двигает строку действий', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const before = await boxOf(page, 'action-bar');
  const channelBefore = await boxOf(page, 'stage-channel-pipeline');
  const menuBefore = await boxOf(page, 'action-bar-menu');

  // Панель меняет раздел, но её ширина (рейл + колонка) остаётся прежней.
  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-section-column')).toBeVisible();

  const after = await boxOf(page, 'action-bar');
  expect(Math.round(after.x)).toBe(Math.round(before.x));
  expect(Math.round(after.width)).toBe(Math.round(before.width));
  const channelAfter = await boxOf(page, 'stage-channel-pipeline');
  expect(Math.round(channelAfter.x)).toBe(Math.round(channelBefore.x));
  const menuAfter = await boxOf(page, 'action-bar-menu');
  expect(Math.round(menuAfter.x + menuAfter.width)).toBe(
    Math.round(menuBefore.x + menuBefore.width)
  );
});

test('левая панель сворачивается до рейла и разворачивается обратно', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const sidebar = page.getByTestId('workspace-sidebar');
  const leftCollapse = page.getByTestId('chapter-tree-collapse');
  await expect(leftCollapse).toBeVisible();
  const leftBox = await leftCollapse.boundingBox();
  expect(leftBox, 'кнопка сворачивания должна быть видна').not.toBeNull();
  expect(Math.round(leftBox!.width)).toBe(28);
  expect(Math.round(leftBox!.height)).toBe(28);

  const wide = await sidebar.boundingBox();
  expect(wide, 'панель должна быть видна').not.toBeNull();
  await leftCollapse.click();
  await expect(page.getByTestId('workspace-sidebar-expand')).toBeVisible();
  await expect
    .poll(async () => (await sidebar.boundingBox())?.width ?? Number.POSITIVE_INFINITY, {
      timeout: 5000,
    })
    .toBeLessThan(wide!.width);

  await page.getByTestId('workspace-sidebar-expand').click();
  await expect
    .poll(async () => (await sidebar.boundingBox())?.width ?? 0, { timeout: 5000 })
    .toBeGreaterThan(wide!.width - 2);
});

/**
 * Общая панель — рейл 56px плюс колонка 288px (`PANEL_RAIL` + `PANEL_COLUMN`).
 * Ширина не зависит от раздела: «Главы» и «План» занимают одну и ту же колонку.
 */
test('слева рейл 56px и колонка 288px на любом разделе', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const rail = await boxOf(page, 'context-rail');
  const tree = await boxOf(page, 'chapter-tree-column');
  expect(Math.round(rail.width)).toBe(56);
  expect(Math.round(tree.width)).toBe(288);

  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-section-column')).toBeVisible();
  const context = await page.getByTestId('context-column').boundingBox();
  expect(context, 'колонка раздела должна быть видна').not.toBeNull();
  expect(Math.round(context!.width)).toBe(288);
});

/**
 * Один столбец — один ярус: значки разделов одной ширины 36px (`RAIL_BTN`).
 * Действий в полосе нет — «Граф сюжета» переехал в меню «…» строки рабочей зоны.
 *
 * Верхняя клетка рейла 48px держит общую линию шапок и кнопку сворачивания;
 * первый значок идёт под ней через отступ полосы 8px.
 */
test('значки рейла — один ярус 36px под шапкой панели', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const plan = await page.getByTestId('context-rail-plan').boundingBox();
  const ideas = await page.getByTestId('context-rail-ideas').boundingBox();
  expect(plan, 'значок плана должен быть виден').not.toBeNull();
  expect(ideas, 'значок идей должен быть виден').not.toBeNull();
  expect(Math.round(plan!.width)).toBe(36);
  expect(Math.round(plan!.height)).toBe(36);
  expect(Math.round(ideas!.width)).toBe(36);
  expect(Math.round(ideas!.height)).toBe(36);
  await expect(page.getByTestId('context-narrative')).toHaveCount(0);

  const rail = await boxOf(page, 'context-rail');
  expect(Math.round(rail.width)).toBe(56);
  const firstIconTop = await page
    .getByTestId('workspace-rail-chapters')
    .evaluate(element => element.getBoundingClientRect().top as number);
  // 48px шапка рейла + 8px верхнего отступа списка.
  expect(Math.round(firstIconTop - rail.y)).toBe(56);
});

/**
 * Общий рейл — тот же явный выбор раздела, что и нижняя вкладка «Мир»: после
 * любого другого раздела «План» открывает план, а не «что открывали последним».
 */
test('рейл открывает выбранный раздел явно после любого другого', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('context-rail-ideas').click();
  await expect(page.getByTestId('context-rail-ideas')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('workspace-rail-chapters').click();
  await expect(page.getByTestId('workspace-rail-chapters')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-rail-plan')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('context-rail-ideas')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('context-section-column')).toBeVisible();
});

/**
 * Низ панели и редактора при идущем прогоне: полоса живёт своим слотом **под**
 * колонками, поэтому низ левой панели и футера редактора остаётся одной линией,
 * а полоса начинается ровно там, где они заканчиваются.
 */
test('при идущем прогоне низ панели и редактора на одной линии над полосой', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, RUN_BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();
  // Глава 1 написана: начинаем с неё — прогон сразу встаёт на паузе без вызовов API.
  await page.getByLabel('Начать с главы').fill('1');
  await page.getByRole('button', { name: 'Запустить', exact: true }).click();

  const monitor = page.getByTestId('continuous-run-monitor');
  await expect(monitor).toContainText('Глава 1 готова');
  await monitor.getByTestId('run-monitor-collapse').click();

  const dock = page.getByTestId('continuous-run-dock');
  await expect(dock).toBeVisible();

  await expectOneLine(page, ['chapter-tree-column', 'chapter-meta-row']);

  const dockTop = await dock.evaluate(node => node.getBoundingClientRect().top as number);
  const columnBottom = await bottomOf(page, 'chapter-tree-column');
  expect(Math.abs(dockTop - columnBottom)).toBeLessThanOrEqual(TOLERANCE);
});

test('постоянная кнопка чата видна в строке действий', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const chatButton = page.getByTestId('action-bar-chat');
  await expect(chatButton).toBeVisible();
  await expect(chatButton).toHaveAttribute('aria-label', 'Открыть чат');
  await expect(chatButton).toHaveAttribute('aria-pressed', 'false');
});

test('без ключа онбординг виден и предлагает бесплатный путь', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await expect(page.getByTestId('workspace-onboarding')).toBeVisible();
  const noKey = page.getByTestId('onboarding-no-key');
  await expect(noKey).toBeVisible();
  await expect(noKey).toContainText('внешний чат');
});

test('подсказка онбординга рендерится под строкой действий и не сдвигает линию', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedApiKey(page);
  await seedBook(page, BOOK);
  await gotoApp(page);

  const onboarding = page.getByTestId('workspace-onboarding');
  await expect(onboarding).toBeVisible();

  // Подсказка начинается там, где заканчивается строка действий.
  const bar = await boxOf(page, 'action-bar');
  const onboardingTop = await onboarding.evaluate(
    element => element.getBoundingClientRect().top as number
  );
  expect(Math.abs(onboardingTop - (bar.y + bar.height))).toBeLessThanOrEqual(TOLERANCE);

  // И шапка панели остаётся на одной линии со строкой действий.
  await page.getByTestId('context-rail-plan').click();
  await expectOneLine(page, ['context-section-header', 'action-bar']);
});

/**
 * Тач-указатель: кнопка шапки дерева растёт до 32px (`TOUCH_ROW_H`), строка 48px
 * остаётся целой. Значки полосы — свой ярус 36px (`RAIL_BTN`) и на таче его не
 * меняют: это не кнопка шапки.
 */
test.describe('тач-указатель', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1280, height: 900 } });

  test('кнопка шапки дерева на coarse pointer — 32×32', async ({ page }) => {
    await seedBook(page, BOOK);
    await gotoApp(page);

    const coarse = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
    expect(coarse, 'эмуляция тач-указателя должна давать pointer: coarse').toBe(true);

    const box = await page.getByTestId('chapter-tree-collapse').boundingBox();
    expect(box, 'кнопка шапки дерева должна быть видна').not.toBeNull();
    expect(Math.round(box!.width)).toBe(32);
    expect(Math.round(box!.height)).toBe(32);

    await page.getByTestId('context-rail-plan').click();
    await expect(page.getByTestId('context-section-collapse')).toHaveCount(0);
  });
});
