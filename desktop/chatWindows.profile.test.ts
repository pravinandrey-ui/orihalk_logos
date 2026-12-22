import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import type { ChatBrowserProfile } from '../src/utils/chatBrowserProfile';

/**
 * Main-часть «Браузера чатов». Проверяем не рендер mocked DOM, а реальный
 * набор CDP-команд: «Как в системе» обязан снять прежние перекрытия и не
 * оставить ранний скрипт подмены в открытом документе.
 */
const H = vi.hoisted(() => ({
  commands: [] as Array<{ method: string; params: Record<string, unknown> }>,
  sessionAgents: [] as string[],
  viewAgents: [] as string[],
  loads: [] as string[],
}));

vi.mock('electron', () => {
  class FakeWebContents {
    id = 1;
    debugger = {
      attach: vi.fn(),
      detach: vi.fn(),
      sendCommand: vi.fn(async (method: string, params: Record<string, unknown> = {}) => {
        H.commands.push({ method, params });
        if (method === 'Page.addScriptToEvaluateOnNewDocument') {
          return { identifier: `script-${H.commands.length}` };
        }
        return {};
      }),
    };
    getUserAgent = vi.fn(() => 'System-UA');
    setUserAgent = vi.fn((ua: string) => H.viewAgents.push(ua));
    loadURL = vi.fn(async (url: string) => {
      H.loads.push(url);
    });
    on = vi.fn();
    setWindowOpenHandler = vi.fn();
    setMenuBarVisibility = vi.fn();
    isDestroyed = () => false;
    isLoading = () => false;
    getTitle = () => 'Чат';
    getURL = () => 'https://giga.chat/';
    getZoomFactor = () => 1;
    navigationHistory = { canGoBack: () => false, canGoForward: () => false };
    focus = vi.fn();
    close = vi.fn();
    stop = vi.fn();
    reload = vi.fn();
    send = vi.fn();
    executeJavaScript = vi.fn(async () => '{}');
  }
  class FakeView {
    webContents = new FakeWebContents();
    setVisible = vi.fn();
    setBounds = vi.fn();
  }
  class FakeOwner {
    contentView = { addChildView: vi.fn(), removeChildView: vi.fn() };
    webContents = { send: vi.fn(), getZoomFactor: () => 1 };
    isDestroyed = () => false;
    getContentSize = () => [1200, 800];
  }
  return {
    app: { getPath: () => '/nonexistent-orihalk-logs' },
    BrowserWindow: FakeOwner,
    WebContentsView: FakeView,
    shell: { openExternal: vi.fn() },
    ipcMain: { handle: vi.fn(), on: vi.fn() },
    session: {
      fromPartition: () => ({
        getUserAgent: () => 'System-UA',
        setUserAgent: (ua: string) => H.sessionAgents.push(ua),
        setPermissionRequestHandler: vi.fn(),
        setPermissionCheckHandler: vi.fn(),
        webRequest: { onBeforeRequest: vi.fn() },
        flushStorageData: vi.fn(),
        cookies: { get: vi.fn(async () => []), flushStore: vi.fn(async () => undefined) },
        clearStorageData: vi.fn(async () => undefined),
        clearCache: vi.fn(async () => undefined),
        clearAuthCache: vi.fn(async () => undefined),
      }),
    },
  };
});

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

let api: typeof import('./chatWindows');
let owner: BrowserWindow;

beforeEach(async () => {
  H.commands.length = 0;
  H.sessionAgents.length = 0;
  H.viewAgents.length = 0;
  H.loads.length = 0;
  vi.resetModules();
  api = await import('./chatWindows');
  owner = {
    contentView: { addChildView: () => undefined, removeChildView: () => undefined },
    webContents: { send: () => undefined, getZoomFactor: () => 1 },
    isDestroyed: () => false,
    getContentSize: () => [1200, 800],
  } as unknown as BrowserWindow;
});

afterEach(() => {
  api?.closeAllChatViews();
});

function command(method: string) {
  return H.commands.filter(item => item.method === method);
}

describe('chatWindows: профиль встроенного чата', () => {
  it('mac-пресет ставит MacIntel и client hints macOS, а не Win32', async () => {
    const profile: ChatBrowserProfile = {
      ...(await import('../src/utils/chatUaProfiles')).presetChatBrowserProfile('mac'),
    };
    expect(api.openChatView('giga', owner, profile).ok).toBe(true);
    await flush();

    const ua = command('Emulation.setUserAgentOverride');
    expect(ua).toHaveLength(1);
    expect(ua[0].params.userAgent).toContain('Macintosh; Intel Mac OS X 10_15_7');
    expect(ua[0].params.platform).toBe('MacIntel');
    expect((ua[0].params.userAgentMetadata as { platform: string }).platform).toBe('macOS');
    expect(command('Page.addScriptToEvaluateOnNewDocument')).toHaveLength(1);
    expect(H.sessionAgents.at(-1)).toContain('Macintosh');
  });

  it('«Как в системе» снимает CDP-перекрытия и удаляет ранний скрипт', async () => {
    const generator = await import('../src/utils/chatUaProfiles');
    api.openChatView('giga', owner, generator.presetChatBrowserProfile('mac'));
    await flush();
    H.commands.length = 0;

    // Тот же путь, что и при сохранении: openChatView с новым профилем вызывает
    // updateProfile у уже открытого контроллера.
    api.openChatView('giga', owner, { ...generator.presetChatBrowserProfile('windows'), preset: 'system' });
    await flush();

    expect(command('Page.removeScriptToEvaluateOnNewDocument')).toHaveLength(1);
    expect(command('Page.addScriptToEvaluateOnNewDocument')).toHaveLength(0);
    expect(command('Emulation.setUserAgentOverride')).toEqual([
      { method: 'Emulation.setUserAgentOverride', params: { userAgent: '' } },
    ]);
    expect(command('Emulation.setLocaleOverride')).toEqual([
      { method: 'Emulation.setLocaleOverride', params: {} },
    ]);
    expect(command('Emulation.setTimezoneOverride')[0].params).toEqual({ timezoneId: '' });
    // `setHardwareConcurrencyOverride` не поддерживается в текущем Electron и
    // больше не отправляется; после reload ранний скрипт снят, и значение
    // возвращается системное. Команда не должна висеть в журнале.
    expect(command('Emulation.setHardwareConcurrencyOverride')).toHaveLength(0);
    expect(H.viewAgents.at(-1)).toBe('System-UA');
    expect(H.sessionAgents.at(-1)).toBe('System-UA');
  });

  it('после «Как в системе» новый кастомный профиль снова ставит UA и окружение', async () => {
    const generator = await import('../src/utils/chatUaProfiles');
    api.openChatView('giga', owner, {
      ...generator.presetChatBrowserProfile('windows'),
      preset: 'system',
    });
    await flush();
    H.commands.length = 0;

    // «Сохранить и применить»: тот же chatId, но свежий кастомный профиль.
    const custom = generator.generateChatEnvironment({ platform: 'mac', browser: 'edge' });
    api.openChatView('giga', owner, custom);
    await flush();

    expect(command('Page.addScriptToEvaluateOnNewDocument')).toHaveLength(1);
    expect(command('Page.removeScriptToEvaluateOnNewDocument')).toHaveLength(0);
    const ua = command('Emulation.setUserAgentOverride');
    expect(ua).toHaveLength(1);
    expect(ua[0].params.userAgent).toContain('Macintosh');
    expect(ua[0].params.userAgent).toContain('Edg/');
    expect(ua[0].params.platform).toBe('MacIntel');
    expect((ua[0].params.userAgentMetadata as { platform: string }).platform).toBe('macOS');
    expect((ua[0].params.userAgentMetadata as { brands: Array<{ brand: string }> }).brands).toContainEqual({
      brand: 'Microsoft Edge',
      version: '131',
    });
    expect(command('Emulation.setLocaleOverride')[0].params).toEqual({ locale: 'ru-RU' });
    expect(command('Emulation.setTimezoneOverride')[0].params).toEqual({
      timezoneId: 'Europe/Moscow',
    });
  });
});
