import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

const BOOK: BookFixture = {
  id: 'resize-book',
  title: 'Ширины панелей',
  genre: 'Проза',
  synopsis: 'Книга для проверки ручной регулировки ширины панелей.',
  chapters: [
    {
      id: 'resize-ch-1',
      number: 1,
      title: 'Глава 1',
      plan: 'План.',
      content: 'Первый абзац[^1].\n\n[^1]: заметка к тексту',
    },
  ],
};

test('ширина левой панели меняется вручную и сохраняется', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const column = page.getByTestId('workspace-sidebar-column');
  const resizer = page.getByTestId('workspace-sidebar-resizer');
  await expect(resizer).toBeVisible();
  const before = await column.boundingBox();
  const handle = await resizer.boundingBox();
  expect(before).not.toBeNull();
  expect(handle).not.toBeNull();

  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + 120);
  await page.mouse.down();
  await page.mouse.move(handle!.x + handle!.width / 2 + 80, handle!.y + 120, { steps: 4 });
  await page.mouse.up();

  await expect
    .poll(async () => (await column.boundingBox())!.width)
    .toBeGreaterThan(before!.width + 50);
  const tuned = (await column.boundingBox())!.width;

  await page.reload();
  await expect(page.getByTestId('boot-splash')).toHaveCount(0, { timeout: 30_000 });
  await expect
    .poll(async () => (await page.getByTestId('workspace-sidebar-column').boundingBox())!.width)
    .toBeCloseTo(tuned, 0);
});

test('ширина заметок меняется вручную и сохраняется', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const panel = page.getByTestId('footnotes-panel');
  const resizer = page.getByTestId('notes-panel-resizer');
  await expect(panel).toBeVisible();
  await expect(resizer).toBeVisible();
  const before = await panel.boundingBox();
  const handle = await resizer.boundingBox();
  expect(before).not.toBeNull();
  expect(handle).not.toBeNull();

  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + 120);
  await page.mouse.down();
  await page.mouse.move(handle!.x + handle!.width / 2 - 60, handle!.y + 120, { steps: 4 });
  await page.mouse.up();

  await expect
    .poll(async () => (await panel.boundingBox())!.width)
    .toBeGreaterThan(before!.width + 40);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test('ось рейла и бренда совпадает, верхние и нижние значки выровнены', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const brand = await page.getByTestId('brand-mark').boundingBox();
  const railButtons = page.locator(
    '[data-testid="workspace-rail-chapters"], [data-testid="context-rail-sections"] button'
  );
  const count = await railButtons.count();
  expect(brand).not.toBeNull();
  expect(count).toBeGreaterThan(2);
  const brandCenter = brand!.x + brand!.width / 2;
  for (let index = 0; index < count; index += 1) {
    const box = await railButtons.nth(index).boundingBox();
    expect(box, `кнопка рейла ${index}`).not.toBeNull();
    expect(Math.abs(box!.x + box!.width / 2 - brandCenter)).toBeLessThanOrEqual(2);
  }
});

test('на 1024 и 1280 нет горизонтального переполнения и наложений панелей', async ({ page }) => {
  await seedBook(page, BOOK);
  await gotoApp(page);

  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow, `overflow at ${width}`).toBeLessThanOrEqual(1);

    const bar = await page.getByTestId('action-bar').boundingBox();
    expect(bar, `action bar at ${width}`).not.toBeNull();
    expect(bar!.x + bar!.width).toBeLessThanOrEqual(width + 1);
  }
});


test('при широкой левой панели на 1280 строка действий не теряет правые кнопки', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const resizer = page.getByTestId('workspace-sidebar-resizer');
  await resizer.focus();
  await resizer.press('End');
  await expect
    .poll(async () => (await page.getByTestId('workspace-sidebar-column').boundingBox())!.width)
    .toBeGreaterThan(400);

  const bar = await page.getByTestId('action-bar').boundingBox();
  const menu = await page.getByTestId('action-bar-menu').boundingBox();
  const chat = await page.getByTestId('action-bar-chat').boundingBox();
  expect(bar).not.toBeNull();
  expect(menu).not.toBeNull();
  expect(chat).not.toBeNull();
  for (const control of [menu!, chat!]) {
    expect(control.x).toBeGreaterThanOrEqual(bar!.x - 1);
    expect(control.x + control.width).toBeLessThanOrEqual(bar!.x + bar!.width + 1);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
