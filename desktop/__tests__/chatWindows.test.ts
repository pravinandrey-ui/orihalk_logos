import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';

/**
 * Жизненный цикл `WebContentsView` проверяем на подставном electron: main
 * создаёт view скрытым и без bounds, а показывать его должен кэш прямоугольника
 * панели. Иначе при переключении чата (dropdown, свёрнутый док) страница остаётся
 * пустой — это и есть регрессия, которую ловят тесты ниже.
 */
type MockFn = ReturnType<typeof vi.fn>;

interface FakeContents {
  id: number;
  title: string;
  destroyed: boolean;
  url: string;
  on: MockFn;
  getURL: MockFn;
  getTitle: MockFn;
  getUserAgent: MockFn;
  setUserAgent: MockFn;
  isDestroyed: MockFn;
  isLoading: MockFn;
  focus: MockFn;
  stop: MockFn;
  reload: MockFn;
  setWindowOpenHandler: MockFn;
  setMenuBarVisibility: MockFn;
  loadURL: MockFn;
  close: MockFn;
  navigationHistory: {
    canGoBack: MockFn;
    canGoForward: MockFn;
    goBack: MockFn;
    goForward: MockFn;
  };
  debugger: { attach: MockFn; detach: MockFn; sendCommand: MockFn };
}

interface FakeView {
  webContents: FakeContents;
  options: unknown;
  visible: boolean;
  bounds: unknown;
  boundsCalls: unknown[];
}

const H = vi.hoisted(() => ({
  views: [] as FakeView[],
  contents: [] as FakeContents[],
  loads: [] as Array<{ url: string; resolve: () => void; promise: Promise<void> }>,
  sent: [] as Array<{ channel: string; payload: unknown }>,
  added: [] as unknown[],
  removed: [] as unknown[],
  owner: null as unknown as BrowserWindow,
  ownerDestroyed: false,
  zoom: 1,
  contentSize: [1600, 900] as [number, number],
  nextId: 0,
}));

vi.mock('electron', () => {
  function makeContents(): FakeContents {
    const wc: FakeContents = {
      id: ++H.nextId,
      title: 'страница',
      destroyed: false,
      url: '',
      on: vi.fn(),
      getURL: vi.fn(() => wc.url),
      getTitle: vi.fn(() => wc.title),
      getUserAgent: vi.fn(() => 'agent'),
      setUserAgent: vi.fn(),
      isDestroyed: vi.fn(() => wc.destroyed),
      isLoading: vi.fn(() => false),
      focus: vi.fn(),
      stop: vi.fn(),
      reload: vi.fn(),
      setWindowOpenHandler: vi.fn(),
      setMenuBarVisibility: vi.fn(),
      loadURL: vi.fn((url: string) => {
        const entry: { url: string; resolve: () => void; promise: Promise<void> } = {
          url,
          resolve: () => undefined,
          promise: Promise.resolve(),
        };
        entry.promise = new Promise<void>(resolve => {
          entry.resolve = () => resolve();
        });
        H.loads.push(entry);
        wc.url = url;
        return entry.promise;
      }),
      close: vi.fn(() => {
        wc.destroyed = true;
      }),
      navigationHistory: {
        canGoBack: vi.fn(() => false),
        canGoForward: vi.fn(() => false),
        goBack: vi.fn(),
        goForward: vi.fn(),
      },
      debugger: {
        attach: vi.fn(),
        detach: vi.fn(),
        sendCommand: vi.fn(async () => ({})),
      },
    };
    H.contents.push(wc);
    return wc;
  }

  class FakeWebContentsView implements FakeView {
    readonly webContents = makeContents();
    readonly options: unknown;
    visible = false;
    bounds: unknown = null;
    boundsCalls: unknown[] = [];

    constructor(options: unknown) {
      this.options = options;
      H.views.push(this);
    }

    setBounds(bounds: unknown): void {
      this.boundsCalls.push(bounds);
      this.bounds = bounds;
    }

    setVisible(value: boolean): void {
      this.visible = value;
    }
  }

  const fakeSession = {
    setPermissionRequestHandler: vi.fn(),
    setPermissionCheckHandler: vi.fn(),
    webRequest: { onBeforeRequest: vi.fn() },
    setUserAgent: vi.fn(),
    flushStorageData: vi.fn(),
    clearStorageData: vi.fn(async () => undefined),
    clearCache: vi.fn(async () => undefined),
    clearAuthCache: vi.fn(async () => undefined),
    cookies: {
      flushStore: vi.fn(async () => undefined),
      get: vi.fn(async () => []),
    },
  };

  H.owner = {
    isDestroyed: () => H.ownerDestroyed,
    getContentSize: () => H.contentSize,
    contentView: {
      addChildView: vi.fn((view: unknown) => H.added.push(view)),
      removeChildView: vi.fn((view: unknown) => H.removed.push(view)),
    },
    webContents: {
      getZoomFactor: () => H.zoom,
      isDestroyed: () => H.ownerDestroyed,
      send: vi.fn((channel: string, payload: unknown) => H.sent.push({ channel, payload })),
    },
  } as unknown as BrowserWindow;

  return {
    WebContentsView: FakeWebContentsView,
    BrowserWindow: class {},
    session: { fromPartition: vi.fn(() => fakeSession) },
    shell: { openExternal: vi.fn(async () => undefined) },
    ipcMain: { handle: vi.fn(), on: vi.fn() },
  };
});

vi.mock('../log', () => ({ logLine: vi.fn() }));

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const RECT = { x: 120, y: 48, width: 480, height: 720 };

let windows: typeof import('../chatWindows');

beforeEach(async () => {
  H.views.length = 0;
  H.contents.length = 0;
  H.loads.length = 0;
  H.sent.length = 0;
  H.added.length = 0;
  H.removed.length = 0;
  H.ownerDestroyed = false;
  H.zoom = 1;
  H.contentSize = [1600, 900];
  H.nextId = 0;
  vi.resetModules();
  windows = await import('../chatWindows');
});

describe('chatWindows: bounds и жизненный цикл view', () => {
  it('новый view скрыт и без bounds; прямоугольник показывает и кэшируется', async () => {
    expect(windows.openChatView('qwen', H.owner).ok).toBe(true);
    await flush();

    const view = H.views[0]!;
    expect(view.boundsCalls).toHaveLength(0);
    expect(view.visible).toBe(false);

    windows.setChatBounds('qwen', RECT);
    expect(view.bounds).toEqual(RECT);
    expect(view.visible).toBe(true);
    expect(H.sent.some(item => item.channel === 'orihalk:chat-state')).toBe(true);

    windows.hideChatView('qwen');
    expect(view.visible).toBe(false);
  });

  it('переоткрытие восстанавливает сохранённый прямоугольник, в том числе для нового чата', async () => {
    windows.openChatView('qwen', H.owner);
    await flush();
    windows.setChatBounds('qwen', RECT);
    windows.closeChatView('qwen');

    expect(windows.openChatView('qwen', H.owner).ok).toBe(true);
    await flush();
    expect(H.views[1]!.bounds).toEqual(RECT);
    expect(H.views[1]!.visible).toBe(true);

    // Другой сервис ещё не открывался — берём геометрию последней панели.
    windows.closeChatView('qwen');
    expect(windows.openChatView('deepseek', H.owner).ok).toBe(true);
    await flush();
    expect(H.views[2]!.bounds).toEqual(RECT);
    expect(H.views[2]!.visible).toBe(true);
  });

  it('dispose идемпотентен и не затирает живую запись после переоткрытия', async () => {
    windows.openChatView('qwen', H.owner);
    await flush();
    const first = windows.getChatView('qwen');

    windows.closeChatView('qwen');
    windows.closeChatView('qwen');
    expect(H.removed).toHaveLength(1);

    expect(windows.openChatView('qwen', H.owner).ok).toBe(true);
    await flush();
    const second = windows.getChatView('qwen');
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);

    windows.closeChatView('qwen');
    windows.closeChatView('qwen');
    expect(H.removed).toHaveLength(2);
    expect(windows.getChatView('qwen')).toBeNull();
  });

  it('generation guard не публикует состояние от закрытой сессии', async () => {
    windows.openChatView('qwen', H.owner);
    await flush();
    expect(H.loads).toHaveLength(1);
    const staleLoad = H.loads[0]!;

    windows.closeChatView('qwen');
    windows.openChatView('qwen', H.owner);
    await flush();
    expect(H.loads).toHaveLength(2);
    const secondView = H.views[1]!;

    H.sent.length = 0;
    staleLoad.resolve();
    await flush();
    expect(H.sent).toHaveLength(0);
    expect(secondView.webContents.loadURL).toHaveBeenCalledTimes(1);

    H.loads[1]!.resolve();
    await flush();
    expect(H.sent.length).toBeGreaterThan(0);
    expect(H.sent.at(-1)!.payload).toMatchObject({ chatId: 'qwen' });
  });

  it('повторное открытие того же адреса не загружает страницу дважды', async () => {
    expect(windows.openCustomChatView('https://chat.example.com/', H.owner).ok).toBe(true);
    await flush();
    const contents = H.views[0]!.webContents;
    expect(H.loads).toHaveLength(1);
    H.loads[0]!.resolve();
    await flush();

    const loadsBefore = contents.loadURL.mock.calls.length;
    windows.openCustomChatView('https://chat.example.com/', H.owner);
    await flush();
    expect(H.views).toHaveLength(1);
    expect(contents.loadURL).toHaveBeenCalledTimes(loadsBefore);
    expect(H.loads).toHaveLength(1);

    windows.openCustomChatView('https://another.example.com/', H.owner);
    await flush();
    expect(contents.loadURL).toHaveBeenCalledTimes(loadsBefore + 1);
    expect(H.loads).toHaveLength(2);
  });
});
