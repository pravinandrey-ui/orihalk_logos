#!/usr/bin/env node
/**
 * Генерация нативных и PWA-иконок из `public/app-icon.svg`.
 *
 * Иконка приложения — самостоятельный знак: тёмная скруглённая плитка с
 * фирменной лентой, а не старый белый квадрат вокруг светлого знака.
 * Источник — `public/app-icon.png` (и непрозрачный `app-icon-square.png` для
 * maskable/apple-touch); скрипт собирает PNG (hicolor/PWA), PNG-in-ICO и ICNS.
 *
 *   pnpm run icons:app
 *
 * Браузер берётся из Playwright, как у `brand:assets`; сеть не нужна.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const SOURCE_PATH = path.join(PUBLIC, 'app-icon.png');
const SQUARE_PATH = path.join(PUBLIC, 'app-icon-square.png');

async function launchBrowser() {
  for (const options of [{}, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      return await chromium.launch(options);
    } catch {
      /* пробуем следующий канал */
    }
  }
  throw new Error('Не удалось запустить браузер. Выполните pnpm exec playwright install chromium.');
}

async function render(browser, size, sourcePath = SOURCE_PATH) {
  const source = await readFile(sourcePath);
  const uri = `data:image/png;base64,${source.toString('base64')}`;
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  });
  try {
    await page.setContent(
      `<!doctype html><html><body style="margin:0;width:${size}px;height:${size}px;background:transparent">
        <img src="${uri}" width="${size}" height="${size}" style="display:block" alt="" />
      </body></html>`,
      { waitUntil: 'load' }
    );
    return await page.screenshot({
      omitBackground: true,
      clip: { x: 0, y: 0, width: size, height: size },
    });
  } finally {
    await page.close();
  }
}

function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const directory = Buffer.alloc(16 * images.length);
  let offset = header.length + directory.length;
  images.forEach(({ size, data }, index) => {
    const at = index * 16;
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

function buildIcns(images) {
  const chunkTypes = new Map([
    [16, 'icp4'],
    [32, 'icp5'],
    [64, 'icp6'],
    [128, 'ic07'],
    [256, 'ic08'],
    [512, 'ic09'],
    [1024, 'ic10'],
  ]);
  const chunks = images
    .filter(image => chunkTypes.has(image.size))
    .map(image => {
      const header = Buffer.alloc(8);
      header.write(chunkTypes.get(image.size), 0, 4, 'ascii');
      header.writeUInt32BE(image.data.length + 8, 4);
      return Buffer.concat([header, image.data]);
    });
  const total = 8 + chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const header = Buffer.alloc(8);
  header.write('icns', 0, 4, 'ascii');
  header.writeUInt32BE(total, 4);
  return Buffer.concat([header, ...chunks]);
}

async function main() {
  await mkdir(path.join(PUBLIC, 'icons'), { recursive: true });
  const browser = await launchBrowser();
  try {
    const images = new Map();
    for (const size of [16, 24, 32, 48, 64, 128, 144, 180, 192, 256, 384, 512, 1024]) {
      images.set(size, await render(browser, size));
    }
    await writeFile(path.join(PUBLIC, 'icon.ico'), buildIco([16, 24, 32, 48, 64, 128, 256].map(size => ({ size, data: images.get(size) }))));
    await writeFile(path.join(PUBLIC, 'icon.icns'), buildIcns([16, 32, 64, 128, 256, 512, 1024].map(size => ({ size, data: images.get(size) }))));
    for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
      await writeFile(path.join(PUBLIC, 'icons', `${size}x${size}.png`), images.get(size));
    }
    for (const [name, size] of [
      ['icon-144.png', 144],
      ['icon-192.png', 192],
      ['icon-256.png', 256],
      ['icon-384.png', 384],
      ['icon-512.png', 512],
    ]) {
      await writeFile(path.join(PUBLIC, name), images.get(size));
    }
    for (const [name, size] of [
      ['icon-maskable-192.png', 192],
      ['icon-maskable-512.png', 512],
      ['apple-touch-icon.png', 180],
    ]) {
      await writeFile(path.join(PUBLIC, name), await render(browser, size, SQUARE_PATH));
    }
    console.log('icons:app — icon.ico, icon.icns, PNG-набор и PWA-иконки обновлены');
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
