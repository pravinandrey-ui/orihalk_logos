import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  encodeWindowsVbs,
  linuxUnit,
  macPlist,
  windowsLogPath,
  windowsVbs,
} from '../service.mjs';

/**
 * Пути с кириллицей и пробелами — не экзотика: nvm/Homebrew ставятся в профиль
 * пользователя, а Windows-профиль часто называется по-русски. Генераторы
 * обязаны работать с ними без потери символов и без обращения к pnpm.
 */
const posix = {
  nodePath: '/home/андрей/.nvm/versions/node/v22/bin/node',
  launcherPath: '/home/андрей/проект/launcher/orichalc.mjs',
  vitePath: '/home/андрей/проект/node_modules/vite/bin/vite.js',
  root: '/home/андрей/проект',
  logPath: '/home/андрей/.local/state/orichalc-logos/launcher.log',
  pathEnv: '/home/андрей/.nvm/versions/node/v22/bin:/usr/local/bin:/usr/bin:/bin',
  port: 32123,
};

const win = {
  nodePath: 'C:\\tools\\node.exe',
  launcherPath: 'C:\\Users\\Андрей\\проект\\launcher\\orichalc.mjs',
  vitePath: 'C:\\Users\\Андрей\\проект\\node_modules\\vite\\bin\\vite.js',
  root: 'C:\\Users\\Андрей\\проект',
  logPath: 'C:\\Users\\Public\\OrichalcLogos\\launcher.log',
  pathEnv: 'C:\\tools;C:\\Windows\\System32;C:\\Windows',
  port: 32123,
};

describe('systemd: абсолютные пути вместо PATH оболочки', () => {
  it('пишет node/launcher/vite и PATH в юнит, pnpm не нужен', () => {
    const unit = linuxUnit(posix);
    expect(unit).toContain(`ExecStart="${posix.nodePath}" "${posix.launcherPath}"`);
    expect(unit).toContain(`--service-run --vite "${posix.vitePath}" --port ${posix.port}`);
    expect(unit).toContain(`Environment="PATH=${posix.pathEnv}"`);
    expect(unit).toContain(`WorkingDirectory=${posix.root}`);
    expect(unit).toContain(`StandardOutput=append:${posix.logPath}`);
    expect(unit).not.toMatch(/\bpnpm\b/);
    expect(unit).toContain('WantedBy=default.target');
  });
});

describe('launchd: ProgramArguments и EnvironmentVariables', () => {
  it('сохраняет кириллические пути и передаёт PATH агенту', () => {
    const plist = macPlist(posix);
    expect(plist).toContain(`<string>${posix.nodePath}</string>`);
    expect(plist).toContain(`<string>${posix.vitePath}</string>`);
    expect(plist).toContain('<string>--port</string>');
    expect(plist).toContain(`<string>${posix.port}</string>`);
    expect(plist).toContain('<key>ProgramArguments</key>');
    expect(plist).toContain('--service-run');
    expect(plist).toContain(`<key>PATH</key><string>${posix.pathEnv}</string>`);
    expect(plist).toContain(`<key>WorkingDirectory</key><string>${posix.root}</string>`);
    expect(plist).not.toContain('>pnpm<');
  });

  it('экранирует XML-спецсимволы в путях', () => {
    const plist = macPlist({ ...posix, root: '/Users/a&b<"c/проект' });
    expect(plist).toContain('/Users/a&amp;b&lt;&quot;c/проект');
    expect(plist).not.toContain('/Users/a&b<"c/проект');
  });
});

describe('VBS планировщика Windows', () => {
  it('генератор даёт текст с кириллицей и удвоенными кавычками', () => {
    const vbs = windowsVbs(win);
    expect(vbs).toContain(`sh.CurrentDirectory = "${win.root}"`);
    expect(vbs).toContain(win.nodePath);
    expect(vbs).toContain(win.launcherPath);
    expect(vbs).toContain(win.vitePath);
    expect(vbs).toContain('--service-run');
    expect(vbs).toContain('""'); // кавычки cmd внутри VBScript-строки удвоены
  });

  it('записанный файл начинается с FF FE и читается как UTF-16LE', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'orichalc-vbs-'));
    try {
      const file = path.join(dir, 'run-hidden.vbs');
      writeFileSync(file, encodeWindowsVbs(windowsVbs(win)));
      const bytes = readFileSync(file);
      expect([...bytes.subarray(0, 2)]).toEqual([0xff, 0xfe]);
      expect(bytes.toString('utf16le')).toContain('Андрей');
      expect(bytes.toString('utf16le')).toContain('проект');
      expect(bytes.toString('utf8')).not.toContain('Андрей');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('журнал живёт в ASCII-пути, а не в кириллическом профиле', () => {
    const log = windowsLogPath('C:\\Users\\Public');
    expect(log).toBe('C:\\Users\\Public\\OrichalcLogos\\launcher.log');
    expect(/^[\x20-\x7e]+$/.test(log)).toBe(true);
  });
});
