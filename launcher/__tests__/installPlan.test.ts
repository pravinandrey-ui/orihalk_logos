import { describe, expect, it } from 'vitest';
import {
  buildDesktopEntry,
  buildLinuxWrapper,
  detectPackageManager,
  installerOptions,
  parseOsRelease,
  recommendInstallOption,
} from '../../scripts/install.mjs';

describe('интерактивный установщик: выбор пути по окружению', () => {
  it('разбирает /etc/os-release и узнаёт Debian/Ubuntu', () => {
    const distro = parseOsRelease(
      'NAME="Ubuntu"\nVERSION_ID="24.04"\nPRETTY_NAME="Ubuntu 24.04 LTS"\nID=ubuntu\nID_LIKE=debian\n'
    );
    expect(distro).toMatchObject({
      id: 'ubuntu',
      versionId: '24.04',
      prettyName: 'Ubuntu 24.04 LTS',
    });
    expect(distro.like).toContain('debian');
  });

  it('предлагает пакетный менеджер своей ОС и не выдумывает чужой', () => {
    expect(detectPackageManager('linux', ['apt-get', 'dpkg'], 'ubuntu')?.id).toBe('apt');
    expect(detectPackageManager('linux', ['dnf'], 'fedora')?.id).toBe('dnf');
    expect(detectPackageManager('linux', ['pacman'], 'arch')?.id).toBe('pacman');
    expect(detectPackageManager('linux', [], 'ubuntu')).toBeNull();
    expect(detectPackageManager('win32', ['winget'])?.id).toBe('winget');
    expect(detectPackageManager('darwin', ['brew'])?.id).toBe('brew');
  });

  it('на графическом столе рекомендует Electron, в headless — локальный веб-службу', () => {
    const base = {
      platform: 'linux',
      arch: 'x64',
      artifact: null,
      serviceMechanism: 'systemd --user',
    };
    expect(recommendInstallOption({ ...base, hasGraphicalSession: true }).id).toBe('electron');
    const headless = recommendInstallOption({ ...base, hasGraphicalSession: false });
    expect(headless.id).toBe('web-service');
    expect(headless.reason).toContain('автозапуск');
  });

  it('в меню есть служба автозапуска и она рекомендуется для headless', () => {
    const options = installerOptions({
      platform: 'linux',
      arch: 'x64',
      artifact: null,
      serviceMechanism: 'systemd --user',
      hasGraphicalSession: false,
    });
    const webService = options.find(item => item.id === 'web-service');
    expect(webService?.recommended).toBe(true);
    expect(webService?.hint).toContain('systemd --user');
    expect(options.find(item => item.id === 'web-foreground')?.hint).toContain('без автозапуска');
  });

  it('desktop entry ведёт на абсолютный путь и группирует окно под иконкой', () => {
    const entry = buildDesktopEntry({ execPath: '/home/a b/.local/opt/orichalc-logos/orichalc-logos' });
    expect(entry).toContain('Name=Орихалк Логос');
    expect(entry).toContain('Exec="/home/a b/.local/opt/orichalc-logos/orichalc-logos" %U');
    expect(entry).toContain('Icon=orichalc-logos');
    expect(entry).toContain('StartupWMClass=orichalc-logos');
    expect(entry).toContain('Categories=Office;');
    expect(
      buildDesktopEntry({ execPath: '/home/andrey/.local/bin/orichalc-logos' })
    ).toContain('Exec=/home/andrey/.local/bin/orichalc-logos %U');
  });

  it('обёртка добавляет --no-sandbox, если chrome-sandbox не setuid-root', () => {
    const script = buildLinuxWrapper('/home/a/.local/opt/orichalc-logos/orichalc-logos');
    expect(script).toContain('chrome-sandbox');
    expect(script).toContain('0 4755');
    expect(script).toContain('exec "$BIN" --no-sandbox "$@"');
    expect(script).toContain('exec "$BIN" "$@"');
    expect(buildLinuxWrapper('/tmp/app.AppImage', { forceNoSandbox: true })).toContain(
      '--no-sandbox "$@"'
    );
  });
});
