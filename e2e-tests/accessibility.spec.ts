import { expect, test } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import { BOOK, expectNoHorizontalScroll } from './fixtures/mobileLayout';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import {
  alphaBlend,
  contrastRatio,
  parseCssColor,
  textContrastMinimum,
  type Rgb,
} from '../src/utils/a11yContrast';

/**
 * Доступность: то, что нельзя проверитьlooking на глаз — контраст, доступные
 * имена и клавиатурный фокус. Проверяем живой DOM, а не копию токенов:
 * полупрозрачная подложка или местный `text-*` легко обходит реестр цветов.
 *
 * Математика контраста — общая с unit-тестами (`utils/a11yContrast.ts`):
 * страница отдаёт только вычисленные цвета, сравнение делает Node.
 */

/** Кнопки с одной иконкой обязаны иметь доступное имя. */
const UNNAMED_ICON_BUTTONS = `(() => {
  const result = [];
  for (const el of document.querySelectorAll('button')) {
    const aria = el.getAttribute('aria-label');
    const labelledBy = el.getAttribute('aria-labelledby');
    const title = el.getAttribute('title');
    const text = (el.textContent || '').trim();
    const icon = !!el.querySelector('svg');
    const srOnly = !!el.querySelector('.sr-only');
    const box = el.getBoundingClientRect();
    if (!aria && !labelledBy && !title && !text && icon && !srOnly && box.width && box.height) {
      result.push(el.dataset.testid || String(el.className).slice(0, 60));
    }
  }
  return result;
})()`;

interface TextSample {
  text: string;
  color: string;
  /** Фоны от ближайшего родителя к корню документа. */
  backgrounds: string[];
  fontSize: number;
  fontWeight: number;
}

/** Снимаем только цвета и метрики: контраст считается в Node. */
const COLLECT_TEXT = `(() => {
  const samples = [];
  for (const el of document.querySelectorAll('body *')) {
    const text = Array.from(el.childNodes)
      .filter(node => node.nodeType === 3)
      .map(node => node.textContent?.trim())
      .filter(Boolean)
      .join(' ');
    if (!text) continue;
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.opacity === '0') continue;
    if (el.classList.contains('sr-only')) continue;
    const backgrounds = [];
    let node = el;
    while (node) {
      const bg = getComputedStyle(node).backgroundColor;
      if (bg && bg !== 'transparent') backgrounds.push(bg);
      node = node.parentElement;
    }
    samples.push({
      text: text.slice(0, 60),
      color: style.color,
      backgrounds,
      fontSize: parseFloat(style.fontSize),
      fontWeight: parseInt(style.fontWeight, 10) || 400,
    });
  }
  return samples;
})()`;

/** Возвращает видимые нарушения контраста с реальными отношениями. */
function contrastViolations(samples: TextSample[]): Array<{ text: string; ratio: number; need: number }> {
  const violations: Array<{ text: string; ratio: number; need: number }> = [];
  for (const sample of samples) {
    const color = parseCssColor(sample.color);
    if (!color || color.a === 0) continue;
    // Фоны идут от ближайшего к корню: накладываем в обратном порядке.
    let background: Rgb = { r: 255, g: 255, b: 255, a: 1 };
    for (const raw of [...sample.backgrounds].reverse()) {
      const layer = parseCssColor(raw);
      if (layer && layer.a > 0) background = alphaBlend(layer, background);
    }
    const foreground = alphaBlend(color, background);
    const ratio = contrastRatio(foreground, background);
    const need = textContrastMinimum(sample.fontSize, sample.fontWeight);
    if (ratio + 0.01 < need) {
      violations.push({ text: sample.text, ratio: Math.round(ratio * 100) / 100, need });
    }
  }
  return violations.sort((a, b) => a.ratio - b.ratio);
}

type A11yTheme = 'light' | 'dark' | 'depth';

async function setTheme(page: Parameters<typeof gotoApp>[0], theme: A11yTheme): Promise<void> {
  await page.addInitScript(
    ([key, value]) => {
      window.localStorage.setItem(key as string, JSON.stringify({ version: 1, data: value }));
    },
    [STORAGE_KEYS.theme, theme] as [string, string]
  );
}

test('иконки без подписи: все интерактивные элементы имеют доступное имя', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const nav = page.getByTestId('app-nav-desktop');
  for (const tab of ['workspace', 'projects', 'bible', 'analytics', 'details', 'settings']) {
    await nav.getByTestId(`app-tab-${tab}`).click();
    expect(await page.evaluate(UNNAMED_ICON_BUTTONS), `вкладка ${tab}`).toEqual([]);
  }
});

test('на телефоне иконки нижних вкладок и листов подписаны', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  expect(await page.evaluate(UNNAMED_ICON_BUTTONS)).toEqual([]);

  await page.getByTestId('mobile-tab-more').click();
  const sheet = page.getByTestId('mobile-more-sheet');
  await expect(sheet).toBeVisible();
  expect(await page.evaluate(UNNAMED_ICON_BUTTONS)).toEqual([]);
  // Разделы с длинными русскими названиями доступны по имени, а не только по тексту.
  await expect(sheet.getByRole('button', { name: 'Библия мира' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});

test('клавиатура: Tab двигает фокус и показывает кольцо, Escape закрывает слой', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('mobile-tab-workspace').focus();
  await page.keyboard.press('Tab');
  const focused = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return null;
    const style = getComputedStyle(el);
    return {
      testId: el.dataset.testid ?? null,
      boxShadow: style.boxShadow,
      outline: style.outlineStyle,
    };
  });
  expect(focused, 'фокус должен оставаться внутри приложения').not.toBeNull();
  // Единый focus-ring: две тени — offset и self, обе видимые (не `none`).
  expect(focused!.boxShadow).not.toBe('none');
  expect(focused!.boxShadow).toMatch(/rgb\(/);

  // Нижний лист закрывается Escape и возвращает фокус в приложение.
  await page.getByTestId('mobile-tab-chapters').click();
  const sheet = page.getByRole('dialog', { name: 'Структура и контекст главы' });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  // Диалог через общую оболочку — тот же контракт Escape.
  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-chapter-history').click();
  const dialog = page.getByRole('dialog', { name: /История версий текста/ });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

const THEME_LABELS: Record<A11yTheme, string> = {
  light: 'светлой',
  dark: 'тёмной',
  depth: '«Глубина»',
};

for (const theme of ['light', 'dark', 'depth'] as const) {
  test(`контраст текста в ${THEME_LABELS[theme]} теме`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await setTheme(page, theme);
    await seedBook(page, BOOK);
    await gotoApp(page);
    const applied = await page.evaluate(() => ({
      dark: document.documentElement.classList.contains('dark'),
      variant: document.documentElement.getAttribute('data-interface-variant'),
    }));
    expect(applied.dark).toBe(theme !== 'light');
    expect(applied.variant).toBe(theme === 'depth' ? 'depth' : 'classic');

    for (const where of ['рабочая зона', 'диалог']) {
      if (where === 'диалог') {
        await page.getByTestId('action-bar-menu').click();
        await page.getByTestId('action-bar-chapter-history').click();
        await expect(page.getByRole('dialog', { name: /История версий текста/ })).toBeVisible();
      }
      const violations = contrastViolations(await page.evaluate(COLLECT_TEXT));
      expect(violations, `${where}: недостаточный контраст ${JSON.stringify(violations)}`).toEqual([]);
    }
    await expectNoHorizontalScroll(page);
  });
}

/**
 * Регрессия: буква в аватаре шапки — это текст названия книги, а не декорация. Полупрозрачная
 * заливка `bg-muted-foreground/60` давала ~2.4:1 в светлой теме.
 */
test('светлая тема: буква аватара шапки контрастна', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const avatar = page.getByTestId('header-profile-menu');
  const measured = await avatar.evaluate(el => {
    const style = getComputedStyle(el);
    // Аватар без ключа API: заливка `bg-muted-foreground`, текст `text-background`.
    return { color: style.color, background: style.backgroundColor, fontSize: parseFloat(style.fontSize) };
  });
  const color = parseCssColor(measured.color)!;
  const background = parseCssColor(measured.background)!;
  const ratio = contrastRatio(color, background);
  expect(ratio, 'буква аватара должна читаться как обычный текст').toBeGreaterThanOrEqual(
    textContrastMinimum(measured.fontSize, 400)
  );
});

test('тёмная тема: аватар и подписи остаются читаемыми', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setTheme(page, 'dark');
  await seedBook(page, BOOK);
  await gotoApp(page);
  await expect(page.locator('html')).toHaveClass(/dark/);
  expect(contrastViolations(await page.evaluate(COLLECT_TEXT))).toEqual([]);
  await expectNoHorizontalScroll(page);
});

test('длинные русские названия не ломают шапку и листы на 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await seedBook(page, {
    ...BOOK,
    title: 'Тишина над маяком, или Долгая дорога к дому, которую никто не помнит',
  });
  await gotoApp(page);

  const title = page.getByTestId('header-book-title');
  await expect(title).toBeVisible();
  const clamp = await title.evaluate(el => getComputedStyle(el).getPropertyValue('-webkit-line-clamp'));
  expect(clamp).toBe('2');
  const measured = await title.evaluate(el => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(measured.scroll).toBeLessThanOrEqual(measured.client + 1);

  await page.getByTestId('mobile-tab-more').click();
  const sheet = page.getByTestId('mobile-more-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Библия мира' })).toBeVisible();
  await expectNoHorizontalScroll(page);
});
