import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import { gotoApp, registerStorageCleanup, seedBook, type BookFixture } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';
import type { Pipeline } from '../src/types/pipeline';

/**
 * Инвариант верхней строки рабочей зоны.
 *
 * Строка действий (`ActionBar`) идёт **над** тремя колонками во всю ширину окна:
 * её монтирует в слот страницы портал `WorkspaceTopRow` (тот же приём, что у
 * полосы прогона), поэтому открытый раздел справа не отбирает у строки 288px.
 *
 * Ниже строки — две панельные линии: шапка дерева глав слева и шапка правого
 * раздела. Они стоят на одной горизонтали. Проверяем измерением
 * `getBoundingClientRect()` с допуском 0.5px, а не на глаз.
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

test('на 1440×900 строка действий идёт во всю ширину, а шапки колонок — на одной линии', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const bar = await boxOf(page, 'action-bar');
  // От левого до правого края окна: строка выше колонок, а не внутри центральной.
  expect(Math.round(bar.x)).toBe(0);
  expect(Math.round(bar.width)).toBe(1440);

  // Шапка дерева глав ниже строки действий и на одной линии с шапкой раздела.
  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-section-header')).toBeVisible();
  await expectOneLine(page, ['chapter-tree-header', 'context-section-header']);
  const treeBottom = await bottomOf(page, 'chapter-tree-header');
  expect(treeBottom, 'шапка дерева ниже строки действий').toBeGreaterThan(
    bar.y + bar.height - TOLERANCE
  );
});

test('на 1280×800 открытие раздела не двигает строку действий', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const before = await boxOf(page, 'action-bar');
  const channelBefore = await boxOf(page, 'stage-channel-pipeline');
  const menuBefore = await boxOf(page, 'action-bar-menu');

  // Полоса значков не исчезает: она и есть вход в панель (как рейл дерева глав).
  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-section-column')).toBeVisible();

  // Открытый раздел добавляет колонку справа, но строку действий не сжимает.
  const after = await boxOf(page, 'action-bar');
  expect(Math.round(after.x)).toBe(Math.round(before.x));
  expect(Math.round(after.width)).toBe(Math.round(before.width));
  const channelAfter = await boxOf(page, 'stage-channel-pipeline');
  expect(Math.round(channelAfter.x)).toBe(Math.round(channelBefore.x));
  const menuAfter = await boxOf(page, 'action-bar-menu');
  expect(Math.round(menuAfter.x + menuAfter.width)).toBe(
    Math.round(menuBefore.x + menuBefore.width)
  );

  await expectOneLine(page, ['chapter-tree-header', 'context-section-header']);

  // Сворачивание — повторное нажатие значка: колонка уходит, строка стоит там же.
  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-section-column')).toHaveCount(0);
  await expect(page.getByTestId('context-rail')).toBeVisible();
  const collapsed = await boxOf(page, 'action-bar');
  expect(Math.round(collapsed.x)).toBe(Math.round(before.x));
  expect(Math.round(collapsed.width)).toBe(Math.round(before.width));
});

/**
 * Симметрия панелей: у левой в шапке кнопка 28×28, у правой такой кнопки больше
 * нет — раздел сворачивается пиктограммой полосы. Левая пара «колонка → рейл»
 * остаётся, правая живёт по правилу «значок открывает и он же сворачивает».
 */
test('у левой панели кнопка 28×28, у правого раздела кнопки нет', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Левая колонка: 28×28 в шапке панели, свёрнутый вид — рейл с «Развернуть».
  const leftColumn = page.getByTestId('chapter-tree-column');
  const leftCollapse = page.getByTestId('chapter-tree-collapse');
  await expect(leftCollapse).toBeVisible();
  const leftBox = await leftCollapse.boundingBox();
  expect(leftBox, 'кнопка сворачивания слева должна быть видна').not.toBeNull();
  expect(Math.round(leftBox!.width)).toBe(28);
  expect(Math.round(leftBox!.height)).toBe(28);

  const wide = await leftColumn.boundingBox();
  await leftCollapse.click();
  // Свёрнутый вид — рейл: ширина уменьшается с переходом. Ждём факта, а не читаем
  // `boundingBox` сразу после клика — иначе гонка с CSS-переходом.
  await expect
    .poll(async () => (await leftColumn.boundingBox())?.width ?? Number.POSITIVE_INFINITY, {
      timeout: 5000,
    })
    .toBeLessThan(wide!.width);
  const narrow = await leftColumn.boundingBox();
  expect(wide, 'колонка глав должна быть видна').not.toBeNull();
  expect(narrow, 'колонка глав остаётся рейлом').not.toBeNull();
  expect(narrow!.width).toBeLessThan(wide!.width);
  await expect(leftColumn.getByRole('button', { name: 'Развернуть' })).toBeVisible();

  // Правая область: пока раздел не открыт, сворачивать нечего — кнопки нет, а
  // полоса значков уже на экране. Входа в шапке приложения тоже нет.
  await expect(page.getByTestId('context-column')).toBeVisible();
  await expect(page.getByTestId('context-rail')).toBeVisible();
  await expect(page.getByTestId('context-section-collapse')).toHaveCount(0);
  await expect(page.getByTestId('header-context')).toHaveCount(0);

  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-section-column')).toBeVisible();
  await expect(page.getByTestId('context-section-collapse')).toHaveCount(0);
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

/**
 * Правая область — «полоса + раздел», а не колонка постоянной ширины.
 *
 * Без открытого раздела справа остаётся только полоса значков (`PANEL_RAIL`,
 * 56px) — текст главы не платит за пустую панель. Открытый раздел добавляет
 * колонку `PANEL_COLUMN` (288px), и правая область становится 344px.
 */
test('справа полоса значков 56px, открытый раздел добавляет колонку 288px', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const left = await page.getByTestId('chapter-tree-column').boundingBox();
  const railOnly = await page.getByTestId('context-column').boundingBox();
  expect(left, 'колонка глав должна быть видна').not.toBeNull();
  expect(railOnly, 'полоса значков должна быть видна').not.toBeNull();
  expect(Math.round(left!.width)).toBe(288);
  expect(Math.round(railOnly!.width)).toBe(56);

  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-section-column')).toBeVisible();
  const withSection = await page.getByTestId('context-column').boundingBox();
  expect(withSection, 'область с открытым разделом должна быть видна').not.toBeNull();
  expect(Math.round(withSection!.width)).toBe(288 + 56);
});

/**
 * Один столбец — один ярус: значки разделов одной ширины 36px (`RAIL_BTN`).
 * Действий в полосе нет — «Граф сюжета» переехал в меню «…» строки рабочей зоны.
 *
 * Верхней клетки 48px в полосе больше нет: строка действий идёт над всеми
 * колонками, поэтому первый значок стоит вплотную под ней (отступ полосы 8px), а
 * не через пустую шапку.
 */
test('значки полосы — один ярус 36px, верхней клетки в полосе нет', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enableExpertMode(page);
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

  // Полоса 56px, и её первый значок — сразу под строкой действий: отступ полосы
  // `py-2` (8px). Была бы клетка 48px — вышло бы 56.
  const rail = await boxOf(page, 'context-rail');
  expect(Math.round(rail.width)).toBe(56);
  const firstIconTop = await page
    .getByTestId('context-rail')
    .getByRole('button')
    .first()
    .evaluate(element => element.getBoundingClientRect().top as number);
  expect(Math.round(firstIconTop - rail.y)).toBe(8);
});

/**
 * Низ колонок при идущем прогоне: полоса живёт своим слотом **под** тремя
 * колонками, поэтому низ дерева и контекста остаётся одной линией, а полоса
 * начинается ровно там, где они заканчиваются. Раньше док стоял внутри
 * центральной колонки и делал ступеньку высотой 48px.
 */
test('при идущем прогоне низ дерева и контекста на одной линии над полосой', async ({ page }) => {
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

  // Низ обеих колонок совпадает — ступеньки между панелями нет.
  await expectOneLine(page, ['chapter-tree-column', 'context-column']);

  // И полоса начинается там же: она не отнимает высоту у одной из колонок.
  const dockTop = await dock.evaluate(node => node.getBoundingClientRect().top as number);
  const columnBottom = await bottomOf(page, 'chapter-tree-column');
  expect(Math.abs(dockTop - columnBottom)).toBeLessThanOrEqual(TOLERANCE);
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

  // И, главное, шапки колонок остаются на одной линии под строкой.
  await page.getByTestId('context-rail-plan').click();
  await expectOneLine(page, ['chapter-tree-header', 'context-section-header']);
});
