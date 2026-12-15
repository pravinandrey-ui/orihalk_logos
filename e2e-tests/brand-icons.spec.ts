import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Бренд в приложении: знак в шапке, его палитра в тёмной теме, favicon,
 * манифест и og-превью.
 *
 * Знак больше не картинка: `BrandMark` рисует inline SVG, «О» вращается, «Л»
 * стоит. Поэтому вместо пары `<img>` (`brand-mark-light` / `brand-mark-dark`)
 * проверяются две вещи: слой кольца действительно анимирован, слой буквы —
 * никогда, а тёмная тема меняет **значение токена** `--logo-4`, а не подменяет
 * файл. Второй картинки «для графита» в проекте нет.
 *
 * Растр (`favicon.ico`, `icon-*.png`, `apple-touch-icon.png`, `og-image.png`)
 * собирается командой `npm run brand:assets` и коммитится — поэтому здесь
 * проверяется и размер полотна, а не только код ответа.
 */

/** Книга-заготовка: без книги приложение показывает список, а не шапку. */
const BOOK: BookFixture = {
  id: 'brand-book-1',
  title: 'Знак и тишина',
  genre: 'Мистический детектив',
  synopsis: 'Книга для проверки знака бренда в шапке.',
  chapters: [
    {
      id: 'brand-ch-1',
      number: 1,
      title: 'Глава 1: Пролог',
      plan: 'Вводная сцена.',
      content: 'Текст первой главы.',
    },
  ],
};

/** Открывает рабочую зону: знак живёт в шапке, а шапка — только при книге. */
async function openWorkspace(page: Page): Promise<void> {
  await seedBook(page, BOOK);
  await gotoApp(page);
  await expect(page.getByTestId('app-header')).toBeVisible();
}

/** Стиль анимации группы колец: имя, длительность и направление. */
async function ringAnimation(page: Page): Promise<{
  name: string;
  duration: number;
  direction: string;
}> {
  return page.getByTestId('brand-mark-ring-group').first().evaluate(node => {
    const style = getComputedStyle(node);
    return {
      name: style.animationName,
      // `0.00001s` при `prefers-reduced-motion` — поэтому секунды, а не строка.
      duration: Number.parseFloat(style.animationDuration),
      direction: style.animationDirection,
    };
  });
}

/** Значение токена палитры знака в текущей теме. */
async function logoToken(page: Page, token: string): Promise<string> {
  return page.evaluate(
    name => getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
    token
  );
}

test.describe('знак бренда', () => {
  test('шапка показывает inline SVG 36px, картинок нет', async ({ page }) => {
    await openWorkspace(page);

    await expect(page.getByTestId('brand-mark-ring')).toBeVisible();
    await expect(page.getByTestId('brand-mark-letter')).toBeVisible();
    // Растровых ассетов в разметке больше нет: знак — единственный источник.
    await expect(page.locator('[data-testid="brand-mark"] img')).toHaveCount(0);

    const box = (await page.getByTestId('brand-mark').boundingBox()) ?? { width: 0, height: 0 };
    expect(Math.round(box.width)).toBe(36);
    expect(Math.round(box.height)).toBe(36);
  });

  test('кольцо вращается, буква не вращается никогда', async ({ page }) => {
    await openWorkspace(page);

    const ring = await ringAnimation(page);
    // Выбранный знак — 12 секунд на виток (`CHOSEN_MARK_TURNS`), ровно.
    expect(ring.name).toBe('spin');
    expect(ring.duration).toBe(12);
    expect(ring.direction).toBe('normal');

    // Встречная лента идёт назад: направление — свойство слоя, не знака.
    const counter = await page
      .getByTestId('brand-mark-ring-group')
      .nth(1)
      .evaluate(node => getComputedStyle(node).animationDirection);
    expect(counter).toBe('reverse');

    const letter = await page
      .getByTestId('brand-mark-letter')
      .evaluate(node => getComputedStyle(node).animationName);
    expect(letter).toBe('none');
  });

  test('при «уменьшить движение» кольцо стоит', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openWorkspace(page);

    const ring = await ringAnimation(page);
    expect(ring.duration).toBeLessThan(1);
  });

  test('тёмная тема меняет палитру знака, а не картинку', async ({ page }) => {
    await openWorkspace(page);

    const light = await logoToken(page, '--logo-4');
    expect(light.length).toBeGreaterThan(0);

    await page.evaluate(() => document.documentElement.classList.add('dark'));
    const dark = await logoToken(page, '--logo-4');

    expect(dark.length).toBeGreaterThan(0);
    // Тёмная тема — посветление того же аметистового диапазона.
    expect(dark).not.toBe(light);
    // Знак нарисован один раз и красится токенами: второго слоя нет.
    await expect(page.getByTestId('brand-mark-ring')).toHaveCount(1);
  });

  test('иконки, манифест и og-превью объявлены и отдаются', async ({ page, request }) => {
    await gotoApp(page);

    // Иконка объявлена как SVG на любой размер и ведёт на статический файл:
    // data-URI приложение больше не собирает (отдельный кейс ниже).
    const svgIcon = page.locator('link[rel="icon"][type="image/svg+xml"]');
    await expect(svgIcon).toHaveCount(1);
    await expect(svgIcon).toHaveAttribute('sizes', 'any');
    // Второго `rel="icon"` нет: он конкурировал с первым, и Chrome выбирал не тот.
    await expect(page.locator('link[rel="icon"]')).toHaveCount(1);
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
      'href',
      '/apple-touch-icon.png'
    );
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/site.webmanifest');
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      /\/og-image\.png$/
    );

    // Набор записей `any` (144–512) и отдельные файлы `maskable`: система
    // обрезает маскейбл по своей маске, поэтому это другой файл, а не тот же.
    for (const path of [
      '/favicon.svg',
      '/favicon.ico',
      '/apple-touch-icon.png',
      '/icon-144.png',
      '/icon-192.png',
      '/icon-256.png',
      '/icon-384.png',
      '/icon-512.png',
      '/icon-maskable-192.png',
      '/icon-maskable-512.png',
      '/og-image.png',
      '/site.webmanifest',
    ]) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
    }

    // Манифест: `any` и `maskable` — раздельные записи, и ни у одной нет
    // склейки «any maskable» (одна картинка не может быть обеими сразу).
    const manifest = await (await request.get('/site.webmanifest')).json();
    const purposes = manifest.icons.map((icon: { purpose?: string }) => icon.purpose);
    expect(purposes).toContain('any');
    expect(purposes).toContain('maskable');
    expect(purposes).not.toContain('any maskable');

    // Размеры полотен: манифест обещает 144–512, og-превью — 1200×630.
    const sizes = await page.evaluate(async () => {
      const measure = (src: string) =>
        new Promise<{ w: number; h: number }>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
          img.onerror = () => reject(new Error(`не загрузилась: ${src}`));
          img.src = src;
        });
      return {
        icon144: await measure('/icon-144.png'),
        icon192: await measure('/icon-192.png'),
        icon256: await measure('/icon-256.png'),
        icon384: await measure('/icon-384.png'),
        icon512: await measure('/icon-512.png'),
        maskable512: await measure('/icon-maskable-512.png'),
        touch: await measure('/apple-touch-icon.png'),
        og: await measure('/og-image.png'),
      };
    });

    expect(sizes.icon144).toEqual({ w: 144, h: 144 });
    expect(sizes.icon192).toEqual({ w: 192, h: 192 });
    expect(sizes.icon256).toEqual({ w: 256, h: 256 });
    expect(sizes.icon384).toEqual({ w: 384, h: 384 });
    expect(sizes.maskable512).toEqual({ w: 512, h: 512 });
    expect(sizes.icon512).toEqual({ w: 512, h: 512 });
    expect(sizes.touch).toEqual({ w: 180, h: 180 });
    expect(sizes.og).toEqual({ w: 1200, h: 630 });
  });

  test('вкладка показывает тот же знак: статический файл, и он декодируется', async ({ page }) => {
    await openWorkspace(page);

    const favicon = page.locator('link[rel="icon"][type="image/svg+xml"]');
    // Иконка одна на всю страницу: второго `rel="icon"` нет — он конкурировал
    // с первым, и Chrome выбирал не тот.
    await expect(favicon).toHaveCount(1);

    const href = (await favicon.getAttribute('href')) ?? '';
    // Никакого data-URI: подмену `href` живого `<link>` Chrome перечитывает не
    // всегда и показывает «битую» пиктограмму.
    expect(href).toBe('/favicon.svg?v=5');
    expect(href).not.toContain('data:');

    // Ключевая проверка: иконка не просто объявлена, а **загружается**.
    // Раньше проверялось наличие `<link>`, и «битая» иконка проходила мимо.
    const decoded = await page.evaluate(async src => {
      return new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => reject(new Error(`иконка не декодировалась: ${src}`));
        img.src = src;
      });
    }, href);

    expect(decoded.width).toBeGreaterThan(0);
    expect(decoded.height).toBeGreaterThan(0);

    // Рисунок — знак «ОЛ»: холст, плашка и четыре заливки (две ленты + две ноги).
    const svg = await (await page.request.get('/favicon.svg')).text();
    expect(svg).toContain('viewBox="0 0 100 100"');
    expect(svg).toContain('<rect');
    expect(svg.match(/<path /g) ?? []).toHaveLength(4);
    // В файле нет каскада: цвета подставлены, переменных не осталось.
    expect(svg).not.toContain('var(');
  });
});
