#!/usr/bin/env node
/**
 * Генерация растровых ассетов бренда из SVG — единственный способ получить
 * `favicon.ico`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` и
 * `og-image.png` в `public/`.
 *
 * Почему отдельная команда, а не шаг сборки: рендер идёт настоящим браузером
 * (Playwright chromium), а `npm run verify` не должен зависеть от браузера.
 * Результат коммитится: SVG — источник правды, PNG/ICO — его снимок.
 *
 *   pnpm exec playwright install chromium
 *   pnpm run brand:assets
 *
 * Источник знака — код (`src/components/brand/markGeometry.ts`). Скрипт его не
 * читает: `.mjs` не может импортировать TS, а рендерить React в строку ради
 * набора картинок дороже, чем держать два SVG-снимка. Снимки — `logo.svg`
 * (знак целиком, цвета светлой палитры) и `favicon.svg` (упрощение под 16px:
 * одна лента потолще, плашка, буква поджата); оба — вариант 1 «Сомкнутое»,
 * поэтому расхождение с разметкой ловится глазами и юнит-тестом на структуру.
 *
 * Что из чего собирается:
 *  - `public/favicon.svg` → `favicon.ico` (16, 32, 48 и 256, PNG-in-ICO) —
 *    упрощённый знак: на 16px градиент из шести стопов и просветы превращаются
 *    в грязь;
 *  - `src/assets/logo.svg` → набор записей `any` (144/192/256/384/512) на
 *    светлой подложке `#FAFAF8`, знак занимает ~88% площади: именно этот файл
 *    видит человек в заголовке окна и на панели задач, и прежние 66%
 *    (маскейбл-безопасная зона) оставляли вокруг знака пустую подложку —
 *    «светлый квадрат» вместо читаемого знака;
 *  - он же → отдельный набор `maskable` (192/512) с полем 66%: система
 *    обрезает такой значок по своей маске, и без поля срезала бы кольцо;
 *  - он же → `apple-touch-icon.png` 180 (раскладка `any`: iOS скругляет сам);
 *  - он же → `og-image.png` 1200×630: знак слева, справа название и теглайн
 *    (строки читаются из `src/utils/brand.ts` на момент генерации, второго
 *    источника нет).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const PUBLIC = resolve(ROOT, 'public');

/** Светлая подложка og-превью; сами иконки — готовые плитки `app-icon.png`. */
const ICON_BACKGROUND = '#FAFAF8';

/**
 * Тексты витрины берём из `brand.ts` разбором источника: файл — TypeScript, а
 * скрипт — `.mjs`, импортировать его напрямую нельзя, а дублировать имя в
 * скрипте — заводить второй источник правды.
 */
async function readBrandStrings() {
  const source = await readFile(resolve(ROOT, 'src/utils/brand.ts'), 'utf8');
  const read = key => {
    const match = source.match(new RegExp(`\\b${key}:\\s*'([^']+)'`));
    if (!match) throw new Error(`brand.ts: не найдено поле «${key}»`);
    return match[1];
  };
  return { name: read('name'), tagline: read('tagline') };
}

/**
 * Браузер для рендера. Сначала пакетный chromium (`npx playwright install
 * chromium`), затем установленный в системе Chrome — тот же приём, что в
 * `playwright.config.ts` вне CI: скачивать браузер ради четырёх картинок
 * не обязательно.
 */
async function launchBrowser() {
  const attempts = [{}, { channel: 'chrome' }, { channel: 'msedge' }];
  let lastError;
  for (const options of attempts) {
    try {
      return await chromium.launch(options);
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(
    `Не удалось запустить браузер для рендера (${lastError?.message ?? 'нет деталей'}). ` +
      'Выполните `pnpm exec playwright install chromium` и повторите `pnpm run brand:assets`.'
  );
}

/** SVG в data-URI: браузер рендерит файл как изображение, без похода в сеть. */
async function fileDataUri(relativePath, mime) {
  const source = await readFile(resolve(ROOT, relativePath));
  return `data:${mime};base64,${source.toString('base64')}`;
}

async function svgDataUri(relativePath) {
  return fileDataUri(relativePath, 'image/svg+xml');
}

/** Снимок страницы ровно `size`×`size` (прозрачность — по флагу). */
async function shootSquare(browser, html, size, opaque) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  });
  try {
    await page.setContent(html, { waitUntil: 'load' });
    return await page.screenshot({
      omitBackground: !opaque,
      clip: { x: 0, y: 0, width: size, height: size },
    });
  } finally {
    await page.close();
  }
}

/** Разметка favicon: знак по центру светлой подложки. */
function iconHtml(uri, size, ratio) {
  const inner = Math.round(size * ratio);
  return `<!doctype html><html><body style="margin:0;width:${size}px;height:${size}px;
    background:${ICON_BACKGROUND};display:flex;align-items:center;justify-content:center">
    <img src="${uri}" width="${inner}" height="${inner}" alt="" />
  </body></html>`;
}

/** Готовая плитка приложения: не подкладываем белый квадрат и не сжимаем знак. */
function appIconHtml(uri, size) {
  return `<!doctype html><html><body style="margin:0;width:${size}px;height:${size}px;background:transparent">
    <img src="${uri}" width="${size}" height="${size}" style="display:block" alt="" />
  </body></html>`;
}

/** Полотно og: 1200×630, знак слева, название и теглайн справа. */
function ogHtml(uri, brand) {
  return `<!doctype html><html><body style="margin:0;width:1200px;height:630px;
    background:${ICON_BACKGROUND};display:flex;align-items:center;gap:72px;padding:0 96px;
    box-sizing:border-box;font-family:'Inter','DejaVu Sans',system-ui,sans-serif">
    <img src="${uri}" width="248" height="248" alt="" />
    <div style="display:flex;flex-direction:column;gap:18px">
      <div style="font-size:26px;letter-spacing:0.18em;text-transform:uppercase;
        font-weight:600;color:#3D7EE8">${brand.tagline}</div>
      <div style="font-size:76px;font-weight:700;letter-spacing:-0.02em;color:#1F1B2E;
        line-height:1.05">${brand.name}</div>
      <div style="width:96px;height:6px;border-radius:9999px;background:#4F86E8"></div>
    </div>
  </body></html>`;
}

/**
 * ICO из PNG-записей (формат PNG-in-ICO): 6-байтная шапка, директория по
 * 16 байт на запись, затем сами PNG. Внешних зависимостей не нужно.
 */
function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  const directory = Buffer.alloc(16 * images.length);
  let offset = header.length + directory.length;
  images.forEach(({ size, data }, index) => {
    const at = index * 16;
    // 256 в ICO кодируется нулём; у нас 16 и 32 — пишем как есть.
    directory.writeUInt8(size >= 256 ? 0 : size, at);
    directory.writeUInt8(size >= 256 ? 0 : size, at + 1);
    directory.writeUInt8(0, at + 2);
    directory.writeUInt8(0, at + 3);
    directory.writeUInt16LE(1, at + 4);
    directory.writeUInt16LE(32, at + 6);
    directory.writeUInt32LE(data.length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });

  return Buffer.concat([header, directory, ...images.map(image => image.data)]);
}

/** Собирает все растры бренда в `public/`. */
export async function generateBrandAssets({ log = console.log } = {}) {
  const brand = await readBrandStrings();
  const faviconUri = await svgDataUri('public/favicon.svg');
  const logoUri = await svgDataUri('src/assets/logo.svg');
  const appIconUri = await fileDataUri('public/app-icon.png', 'image/png');
  const appIconSquareUri = await fileDataUri('public/app-icon-square.png', 'image/png');

  await mkdir(PUBLIC, { recursive: true });
  const browser = await launchBrowser();
  try {
    // 1. favicon.ico: 16/32/48/256 — та же упрощённая геометрия, прозрачный фон.
    const small = [];
    for (const size of [16, 32, 48, 256]) {
      const data = await shootSquare(browser, iconHtml(faviconUri, size, 1), size, false);
      small.push({ size, data });
    }
    await writeFile(resolve(PUBLIC, 'favicon.ico'), buildIco(small));
    log('brand: favicon.ico (16, 32, 48, 256)');

    // 2. Записи `any`: полный знак на светлой подложке, ~88% площади — то, что
    //    видно в заголовке окна и на панели задач.
    const anyIcons = [
      { name: 'icon-144.png', size: 144 },
      { name: 'icon-192.png', size: 192 },
      { name: 'icon-256.png', size: 256 },
      { name: 'icon-384.png', size: 384 },
      { name: 'icon-512.png', size: 512 },
    ];
    for (const icon of anyIcons) {
      const data = await shootSquare(browser, appIconHtml(appIconUri, icon.size), icon.size, false);
      await writeFile(resolve(PUBLIC, icon.name), data);
      log(`brand: ${icon.name} (${icon.size}×${icon.size})`);
    }
    // iOS сам скругляет плитку: отдаём непрозрачный квадрат, без альфа-углов.
    const appleTouch = await shootSquare(browser, appIconHtml(appIconSquareUri, 180), 180, true);
    await writeFile(resolve(PUBLIC, 'apple-touch-icon.png'), appleTouch);
    log('brand: apple-touch-icon.png (180×180)');

    // 3. Записи `maskable`: то же полотно, но поле — безопасная зона 66%,
    //    иначе система срежет кольцо своей маской.
    const maskableIcons = [
      { name: 'icon-maskable-192.png', size: 192 },
      { name: 'icon-maskable-512.png', size: 512 },
    ];
    for (const icon of maskableIcons) {
      const data = await shootSquare(
        browser,
        appIconHtml(appIconSquareUri, icon.size),
        icon.size,
        true
      );
      await writeFile(resolve(PUBLIC, icon.name), data);
      log(`brand: ${icon.name} (${icon.size}×${icon.size}, maskable)`);
    }

    // 3. og:image 1200×630 — превью ссылки.
    const page = await browser.newPage({
      viewport: { width: 1200, height: 630 },
      deviceScaleFactor: 1,
    });
    try {
      await page.setContent(ogHtml(appIconUri, brand), { waitUntil: 'load' });
      const data = await page.screenshot({ clip: { x: 0, y: 0, width: 1200, height: 630 } });
      await writeFile(resolve(PUBLIC, 'og-image.png'), data);
      log('brand: og-image.png (1200×630)');
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

// Прямой запуск (`npm run brand:assets`) — в отличие от импорта из плагина.
const invokedDirectly =
  process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) {
  await generateBrandAssets();
}
