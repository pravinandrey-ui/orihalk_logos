import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Выбранная глава в дереве: в тёмной теме и «Глубине» вокруг неё не должно быть
 * белой рамки. Источник рамки — `ring-offset-1` без варианта: Tailwind рисует
 * offset-ring всегда, белым по умолчанию, даже когда элемент не в фокусе.
 * Здесь проверяем и отсутствие белой обводки, и сохранение акцентной полосы.
 */

const BOOK: BookFixture = {
  id: 'theme-selection-book',
  title: 'Тема выбора',
  genre: 'Мистика',
  synopsis: 'Книга для проверки поверхностей выбранной главы.',
  chapters: [
    { id: 'theme-ch-1', number: 1, title: 'Первая глава' },
    { id: 'theme-ch-2', number: 2, title: 'Вторая глава' },
  ],
};

type Surface = {
  className: string;
  top: string;
  /** Цвет семантического `border-border` в той же теме — эталон для строки. */
  borderToken: string;
  /** Эталоны семантических поверхностей: `bg-muted` и `bg-card`. */
  mutedToken: string;
  cardToken: string;
  left: string;
  topWidth: string;
  leftWidth: string;
  bg: string;
  shadow: string;
};

type Page = import('@playwright/test').Page;

async function mountSelected(page: Page, theme: string) {
  await seedBook(page, BOOK);
  await page.addInitScript(value => {
    window.localStorage.setItem('orichalc-logos-theme', value);
  }, theme);
  await gotoApp(page);
  return page.getByTestId('chapter-tree').locator('[aria-current="true"]');
}

async function selectedSurface(page: Page, theme: string): Promise<Surface> {
  const row = await mountSelected(page, theme);
  await expect(row).toBeVisible();
  return row.evaluate(el => {
    const s = getComputedStyle(el);
    const token = (className: string) => {
      const probe = document.createElement('div');
      probe.className = className;
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    };
    const borderProbe = document.createElement('div');
    borderProbe.className = 'border-border';
    document.body.appendChild(borderProbe);
    const borderToken = getComputedStyle(borderProbe).borderTopColor;
    borderProbe.remove();
    return {
      className: el.className,
      top: s.borderTopColor,
      borderToken,
      // Строка дерева не скруглённая карточка: у неё нет `rounded-xl`, поэтому
      // стеклянное переопределение «Глубины» её не трогает.
      mutedToken: token('bg-muted'),
      cardToken: token('bg-card'),
      left: s.borderLeftColor,
      topWidth: s.borderTopWidth,
      leftWidth: s.borderLeftWidth,
      bg: s.backgroundColor,
      shadow: s.boxShadow,
    };
  }) as Promise<Surface>;
}

/** Невыбранная строка дерева: тоже должна брать семантические токены. */
async function idleRowSurface(page: Page, theme: string) {
  await mountSelected(page, theme);
  const row = page.getByTestId('chapter-tree').getByRole('button', {
    name: 'Глава 2: Вторая глава',
  });
  await expect(row).toBeVisible();
  return row.evaluate(el => {
    const s = getComputedStyle(el);
    return { className: el.className, bg: s.backgroundColor, top: s.borderTopColor };
  });
}

/** Яркость границы: белая обводка в тёмной теме имеет близкую к 255 сумму. */
function isLight(color: string): boolean {
  const rgb = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!rgb) throw new Error(`Не удалось разобрать цвет: ${color}`);
  const [r, g, b] = rgb.slice(1).map(Number);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 180;
}

test('классическая светлая тема: выбранная глава сохраняет прежнюю границу', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const surface = await selectedSurface(page, 'light');
  expect(surface.className).toContain('border-border');
  expect(surface.top).toBe(surface.borderToken);
  expect(surface.bg).toBe(surface.mutedToken);
  expect(surface.leftWidth).toBe('4px');
  expect(surface.shadow).not.toContain('rgb(255, 255, 255)');
  const idle = await idleRowSurface(page, 'light');
  expect(idle.className).toContain('border-border');
  expect(idle.top).toBe(surface.borderToken);
  expect(idle.bg).toBe(surface.cardToken);
});

test('классическая тёмная тема: граница тёмная, акцентная полоса на месте', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const surface = await selectedSurface(page, 'dark');
  expect(surface.top).toBe(surface.borderToken);
  expect(surface.bg).toBe(surface.mutedToken);
  expect(isLight(surface.top)).toBe(false);
  expect(isLight(surface.bg)).toBe(false);
  expect(surface.leftWidth).toBe('4px');
  expect(surface.left).not.toBe(surface.top);
  expect(surface.shadow).not.toContain('rgb(255, 255, 255)');
  const idle = await idleRowSurface(page, 'dark');
  expect(idle.top).toBe(surface.borderToken);
  expect(idle.bg).toBe(surface.cardToken);
  expect(isLight(idle.top)).toBe(false);
  expect(isLight(idle.bg)).toBe(false);
});

test('«Глубина»: у выбранной главы нет белой рамки, остаётся полоса и подложка', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const surface = await selectedSurface(page, 'depth');
  expect(surface.top).toBe(surface.borderToken);
  expect(surface.bg).toBe(surface.mutedToken);
  expect(isLight(surface.top)).toBe(false);
  expect(isLight(surface.bg)).toBe(false);
  expect(surface.leftWidth).toBe('4px');
  expect(surface.left).not.toBe(surface.top);
  expect(surface.bg).not.toBe('rgba(0, 0, 0, 0)');
  expect(surface.shadow).not.toContain('rgb(255, 255, 255)');
  const idle = await idleRowSurface(page, 'depth');
  expect(idle.top).toBe(surface.borderToken);
  expect(idle.bg).toBe(surface.cardToken);
  expect(isLight(idle.top)).toBe(false);
  expect(isLight(idle.bg)).toBe(false);
});

/**
 * Фокус приходит с клавиатуры: `:focus-visible` включается только после ввода
 * с клавиатуры, а не после программного `focus()`.
 */
async function focusedRing(page: Page, theme: string) {
  const row = await mountSelected(page, theme);
  for (let step = 0; step < 40; step += 1) {
    if (await row.evaluate(el => el === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(row).toBeFocused();
  return row.evaluate(el => {
    const probe = document.createElement('div');
    probe.className = 'ring-2 ring-ring';
    document.body.appendChild(probe);
    const style = getComputedStyle(el);
    const probeStyle = getComputedStyle(probe);
    const result = {
      focusVisible: el.matches(':focus-visible'),
      ring: style.getPropertyValue('--tw-ring-color').trim(),
      expected: probeStyle.getPropertyValue('--tw-ring-color').trim(),
      offset: style.getPropertyValue('--tw-ring-offset-color').trim(),
      shadow: style.boxShadow,
    };
    probe.remove();
    return result;
  });
}

for (const [theme, label] of [
  ['dark', 'тёмной теме'],
  ['depth', '«Глубине»'],
] as const) {
  test(`${label}: focus-ring выбранной главы акцентный, не белый`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const ring = await focusedRing(page, theme);
    expect(ring.focusVisible).toBe(true);
    // ring-ring — тот же токен, что у эталонного контрола: акцент темы.
    expect(ring.ring).toBe(ring.expected);
    expect(ring.ring).not.toMatch(/255,\s*255,\s*255/);
    // Offset рисуется только в фокусе и цветом фона, а не белым по умолчанию.
    expect(ring.offset).not.toMatch(/255,\s*255,\s*255/);
    expect(ring.shadow).not.toContain('rgb(255, 255, 255)');
  });
}
