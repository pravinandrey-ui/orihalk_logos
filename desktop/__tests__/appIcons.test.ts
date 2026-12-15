import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { APP_ID, resolveWindowIconPath, windowIconFile } from '../appIdentity';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const checkIcons = require('../../scripts/check-icons.mjs') as {
  readPngSize(buffer: Buffer): { width: number; height: number } | null;
  parseIco(buffer: Buffer): { ok: boolean; sizes?: number[]; error?: string };
  parseIcns(buffer: Buffer): { ok: boolean; sizes?: number[]; error?: string };
  checkAppIconAssets(): { violations: unknown[]; checkedFiles: number };
};

describe('идентичность и иконка окна Electron', () => {
  it('APP_ID совпадает с appId из electron-builder.yml', () => {
    const builder = readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8');
    const appId = builder.match(/^appId:\s*(\S+)/m)?.[1];
    expect(appId).toBe(APP_ID);
  });

  it('выбирает нативный файл иконки по платформе', () => {
    expect(windowIconFile('win32')).toBe('icon.ico');
    expect(windowIconFile('darwin')).toBe('icon.icns');
    expect(windowIconFile('linux')).toBe('icon-512.png');
  });

  it('в разработке берёт public, в упакованной сборке — resources/icons', () => {
    const exists = (file: string) => file.includes(path.join('public', 'icon'));

    expect(
      resolveWindowIconPath({
        isPackaged: false,
        platform: 'win32',
        appPath: '/app',
        resourcesPath: '/unused',
        exists,
      })
    ).toBe(path.join('/app', 'public', 'icon.ico'));

    expect(
      resolveWindowIconPath({
        isPackaged: true,
        platform: 'win32',
        appPath: '/app',
        resourcesPath: '/resources',
        exists: file => file === path.join('/resources', 'icons', 'icon.ico'),
      })
    ).toBe(path.join('/resources', 'icons', 'icon.ico'));
  });

  it('не падает, если файла иконки нет', () => {
    expect(
      resolveWindowIconPath({
        isPackaged: true,
        platform: 'linux',
        appPath: '/app',
        resourcesPath: '/resources',
        exists: () => false,
      })
    ).toBeUndefined();
  });
});

describe('страж иконок установки', () => {
  it('видит валидные форматы и отсутствие нарушений в репозитории', () => {
    expect(checkIcons.readPngSize(readFileSync(path.join(ROOT, 'public/icon-512.png')))).toEqual({
      width: 512,
      height: 512,
    });
    expect(checkIcons.parseIco(readFileSync(path.join(ROOT, 'public/icon.ico')))).toMatchObject({
      ok: true,
      sizes: [16, 24, 32, 48, 64, 128, 256],
    });
    expect(checkIcons.parseIcns(readFileSync(path.join(ROOT, 'public/icon.icns')))).toMatchObject({
      ok: true,
      sizes: [16, 32, 64, 128, 256, 512, 1024],
    });
    expect(checkIcons.checkAppIconAssets().violations).toEqual([]);
  });

  it('ловит битый ICO, усечённый ICNS и не-PNG', () => {
    const ico = readFileSync(path.join(ROOT, 'public/icon.ico'));
    expect(checkIcons.parseIco(Buffer.from('not-an-ico')).ok).toBe(false);
    expect(checkIcons.parseIco(ico.subarray(0, 20)).ok).toBe(false);

    const icns = readFileSync(path.join(ROOT, 'public/icon.icns'));
    expect(checkIcons.parseIcns(Buffer.from('not-an-icns')).ok).toBe(false);
    expect(checkIcons.parseIcns(icns.subarray(0, 32)).ok).toBe(false);

    expect(checkIcons.readPngSize(Buffer.from('not-a-png'))).toBeNull();
  });
});
