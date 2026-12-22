import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Три геометрических регресса, которые ловятся только в браузере.
 *
 *  1. Плашка хранилища: длинная подпись не вылезает за карточку, правая колонка
 *     не наезжает на левую, а на узком окне обе колонки встают стеком.
 *  2. Карточка этапа: номер, заголовок и пометка «выключен» живут на одной
 *     оси; «Что делает / Куда идёт» и подвал пользуются одной сеткой.
 *  3. Настройки: документ не скроллится, внутренняя область скроллится одна,
 *     а навигатор остаётся липким внутри неё.
 */

const BOOK: BookFixture = {
  id: 'layout-grid-book',
  title: 'Счёт шагов',
  genre: 'Проза',
  synopsis: 'Книга для проверки сетки карточек этапов.',
  pipeline: {
    id: 'layout-grid-contour',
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
    ],
  },
  chapters: [
    {
      id: 'layout-grid-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Первый абзац главы.',
    },
  ],
};

async function openProjects(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'К списку книг' }).click();
  await expect(page.getByRole('heading', { name: 'Мои книги и рассказы' })).toBeVisible();
}

async function openPipelines(page: Page): Promise<void> {
  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-advanced').click();
  await page.getByRole('tab', { name: 'Сценарии работы' }).click();
  await expect(page.getByTestId('pipeline-stage-plan')).toBeVisible({ timeout: 30_000 });
}

/** Две колонки одной из двух строк плашки (id стоит на самой сетке). */
const STORAGE_ROWS = ['storage-row-primary', 'storage-row-mirror'] as const;

function storageColumns(page: Page, row: (typeof STORAGE_ROWS)[number]) {
  return page.getByTestId(row).locator(':scope > div');
}

async function documentWidth(page: Page): Promise<{ doc: number; view: number }> {
  return page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    view: window.innerWidth,
  }));
}

test('плашка хранилища: две колонки на 900/1280 и стек без вылезания на узком', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openProjects(page);

  const status = page.getByTestId('storage-status');
  await expect(status).toBeVisible();
  await page.getByTestId('storage-details-toggle').click();

  // Длинное слово — то, что раньше раздвигало карточку: переносится по словам,
  // а не уходит за правый край. Сид меняется редко, повторяем перед каждым замером.
  const stretch = () =>
    page.getByTestId('storage-app-bytes').evaluate(el => {
      el.textContent = `Локальное хранилище: ${'широкоеслово'.repeat(60)}`;
    });

  for (const width of [900, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await stretch();

    const fits = await status.evaluate(el => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(fits.scrollWidth, `плашка не едет по горизонтали на ${width}px`).toBeLessThanOrEqual(
      fits.clientWidth + 1
    );

    for (const row of STORAGE_ROWS) {
      const [left, right] = await Promise.all([
        storageColumns(page, row).nth(0).boundingBox(),
        storageColumns(page, row).nth(1).boundingBox(),
      ]);
      expect(left).not.toBeNull();
      expect(right).not.toBeNull();
      // Правая колонка начинается после левой: кнопки и подписи не наезжают.
      expect(right!.x, `${row}: правая колонка после левой`).toBeGreaterThanOrEqual(
        left!.x + left!.width - 2
      );
      const grid = await storageColumns(page, row).first().evaluate(el => {
        const style = getComputedStyle(el.parentElement!);
        return {
          display: style.display,
          columns: style.gridTemplateColumns.split(' ').length,
        };
      });
      expect(grid.display, `${row}: сетка включена на ${width}px`).toBe('grid');
      expect(grid.columns, `${row}: две колонки на ${width}px`).toBe(2);
    }

    const doc = await documentWidth(page);
    expect(doc.doc, `документ не скроллится по горизонтали на ${width}px`).toBeLessThanOrEqual(
      doc.view + 1
    );
  }

  // Узкое окно: аккуратный стек, горизонтального скролла нет ни у плашки, ни у документа.
  await page.setViewportSize({ width: 375, height: 812 });
  await stretch();
  for (const row of STORAGE_ROWS) {
    const [left, right] = await Promise.all([
      storageColumns(page, row).nth(0).boundingBox(),
      storageColumns(page, row).nth(1).boundingBox(),
    ]);
    expect(right!.y, `${row}: правая колонка уходит под левую`).toBeGreaterThanOrEqual(
      left!.y + left!.height - 2
    );
    const columns = await storageColumns(page, row).first().evaluate(
      el => getComputedStyle(el.parentElement!).gridTemplateColumns.split(' ').length
    );
    expect(columns, `${row}: одна колонка на 375px`).toBe(1);
  }
  const sizes = await status.evaluate(el => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  expect(sizes.sw).toBeLessThanOrEqual(sizes.cw + 1);
  const doc = await documentWidth(page);
  expect(doc.doc).toBeLessThanOrEqual(doc.view + 1);
});

test('раскрытая разбивка хранилища не добавляет горизонтальной прокрутки', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openProjects(page);

  await page.getByTestId('storage-details-toggle').click();
  await page.getByTestId('storage-breakdown-toggle').click();
  await expect(page.getByTestId('storage-breakdown')).toBeVisible();

  for (const width of [900, 375]) {
    await page.setViewportSize({ width, height: 900 });
    const fits = await page.getByTestId('storage-status').evaluate(el => ({
      sw: el.scrollWidth,
      cw: el.clientWidth,
    }));
    expect(fits.sw, `разбивка не вылезает за плашку на ${width}px`).toBeLessThanOrEqual(
      fits.cw + 1
    );
    const doc = await documentWidth(page);
    expect(doc.doc, `документ не скроллится по горизонтали на ${width}px`).toBeLessThanOrEqual(
      doc.view + 1
    );
  }
});

test('карточка этапа: пометка «выключен» под заголовком, сетка и подвал на одной оси', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openPipelines(page);

  const card = page.getByTestId('pipeline-stage-critique');
  const title = card.getByRole('textbox', { name: 'Подпись этапа' });
  const note = card.getByText('Этап выключен — в прогоне не участвует');
  const [titleBox, noteBox] = await Promise.all([title.boundingBox(), note.boundingBox()]);
  expect(titleBox).not.toBeNull();
  expect(noteBox).not.toBeNull();
  expect(Math.abs(noteBox!.x - titleBox!.x), 'пометка начинается под заголовком').toBeLessThanOrEqual(2);
  expect(noteBox!.y, 'пометка ниже заголовка').toBeGreaterThanOrEqual(
    titleBox!.y + titleBox!.height - 2
  );

  // Номер стоит на той же строке, что и заголовок.
  const number = card.locator('[aria-hidden="true"]').first();
  const numberBox = await number.boundingBox();
  expect(numberBox).not.toBeNull();
  expect(numberBox!.x).toBeLessThan(titleBox!.x);
  expect(
    Math.abs(numberBox!.y + numberBox!.height / 2 - (titleBox!.y + titleBox!.height / 2))
  ).toBeLessThanOrEqual(3);

  // Мобильная карточка не обрезается: пометка всё ещё под заголовком.
  await page.setViewportSize({ width: 375, height: 812 });
  const [titleMobile, noteMobile] = await Promise.all([title.boundingBox(), note.boundingBox()]);
  expect(Math.abs(noteMobile!.x - titleMobile!.x)).toBeLessThanOrEqual(2);
  const cardFits = await card.evaluate(el => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  expect(cardFits.sw).toBeLessThanOrEqual(cardFits.cw + 1);
  const doc = await documentWidth(page);
  expect(doc.doc).toBeLessThanOrEqual(doc.view + 1);
});

test('встроенный этап: сводка и подвал выровнены, на узком окне — стек', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoApp(page);
  await openPipelines(page);

  const card = page.getByTestId('pipeline-stage-world');
  await expect(card.getByText('Что делает')).toBeVisible();
  await expect(card.getByText('Куда идёт')).toBeVisible();

  const doing = await card.getByText('Что делает').boundingBox();
  const route = await card.getByText('Куда идёт').boundingBox();
  const estimate = await card.locator('[data-testid^="pipeline-stage-estimate-"]').boundingBox();
  expect(doing).not.toBeNull();
  expect(route).not.toBeNull();
  expect(estimate).not.toBeNull();
  // Левое ребро сводки и подвала — одно; вторая колонка — правее первой.
  expect(Math.abs(estimate!.x - doing!.x)).toBeLessThanOrEqual(2);
  expect(route!.x, 'вторая колонка правее первой').toBeGreaterThan(doing!.x + doing!.width);

  const wrapper = card.getByRole('button', { name: 'Настроить обёртку' });
  const wrapperBox = await wrapper.boundingBox();
  const cardBox = await card.boundingBox();
  expect(wrapperBox!.x + wrapperBox!.width).toBeLessThanOrEqual(
    cardBox!.x + cardBox!.width - 8
  );

  await page.setViewportSize({ width: 375, height: 812 });
  const [doingMobile, routeMobile] = await Promise.all([
    card.getByText('Что делает').boundingBox(),
    card.getByText('Куда идёт').boundingBox(),
  ]);
  expect(routeMobile!.y, 'на узком окне колонки встают стеком').toBeGreaterThanOrEqual(
    doingMobile!.y + doingMobile!.height - 2
  );
  const cardFits = await card.evaluate(el => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  expect(cardFits.sw).toBeLessThanOrEqual(cardFits.cw + 1);
});

test('настройки: один внутренний скролл, документ не двигается, навигатор липкий', async ({
  page,
}) => {
  // Окно ниже содержимого раздела: проверяем именно один внутренний скролл.
  await page.setViewportSize({ width: 1440, height: 560 });
  await gotoApp(page);
  await page.getByTestId('app-tab-settings').click();
  await expect(page.getByTestId('settings-interface')).toBeVisible();

  const metrics = () =>
    page.evaluate(() => {
      const wrappers = [...document.querySelectorAll('main *')].filter(el => {
        const style = getComputedStyle(el);
        return (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          el.scrollHeight > el.clientHeight + 5
        );
      });
      const nav = document.querySelector('[data-testid="settings-nav"]')!;
      const root = document.getElementById('root')!;
      return {
        // `scrollingElement` — тот самый документ, который должен остаться на месте.
        rootScrollHeight: document.scrollingElement!.scrollHeight,
        innerHeight: window.innerHeight,
        windowScrollY: window.scrollY,
        scrollTop: wrappers[0]?.scrollTop ?? -1,
        wrappers: wrappers.length,
        navTop: Math.round(nav.getBoundingClientRect().top),
        overflow: {
          html: getComputedStyle(document.documentElement).overflowY,
          body: getComputedStyle(document.body).overflowY,
          root: getComputedStyle(root).overflowY,
        },
        rootTops: {
          document: document.scrollingElement!.scrollTop,
          body: document.body.scrollTop,
          root: root.scrollTop,
        },
      };
    });

  const expectOneScroll = (m: Awaited<ReturnType<typeof metrics>>) => {
    expect(m.overflow, 'html/body/#root не скроллятся').toEqual({
      html: 'hidden',
      body: 'hidden',
      root: 'hidden',
    });
    expect(m.rootScrollHeight, 'внешней полосы прокрутки нет').toBeLessThanOrEqual(
      m.innerHeight + 1
    );
    expect(m.wrappers, 'внутренний скролл ровно один').toBe(1);
  };

  const before = await metrics();
  expectOneScroll(before);

  const wrapper = page.locator('main .scrollbar-soft');
  await wrapper.hover();
  await page.mouse.wheel(0, 900);
  await expect.poll(() => metrics().then(m => m.scrollTop)).toBeGreaterThan(100);

  const after = await metrics();
  expectOneScroll(after);
  expect(after.windowScrollY, 'документ не ехал вместе с содержимым').toBe(0);
  expect(after.rootTops, 'ни один из трёх корневых уровней не сдвинулся').toEqual({
    document: 0,
    body: 0,
    root: 0,
  });
  expect(after.navTop, 'навигатор прилип к внутреннему скроллу').toBeLessThan(before.navTop);
  expect(after.navTop).toBeGreaterThanOrEqual(49);
  await expect(page.getByTestId('settings-nav')).toBeVisible();
});
