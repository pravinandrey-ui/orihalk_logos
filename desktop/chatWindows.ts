/**
 * Встроенный внешний чат: `WebContentsView` поверх окна приложения.
 *
 * Отдельного окна больше нет. React рисует панель и её шапку, а main ставит
 * нативный view точно в прямоугольник плейсхолдера, который присылает
 * renderer. Так чат выглядит частью интерфейса, а не ещё одним окном ОС.
 *
 * Безопасность прежняя: своя постоянная партиция, sandbox, без Node/preload,
 * запрет loopback и разрешений, кроме записи в буфер.
 */
import {
  BrowserWindow,
  ipcMain,
  session,
  shell,
  WebContentsView,
  type WebContents,
} from 'electron';
import { logLine } from './log';
import type { ChatBrowserProfile } from '../src/utils/chatBrowserProfile';
import {
  chatUserAgentMetadata,
  detectChatUaPlatform,
  presetChatBrowserProfile,
  userAgentForChatProfile,
} from '../src/utils/chatUaProfiles';
import {
  chatPartition,
  isAllowedChatNavigation,
  isAllowedChatPopup,
  isAllowedExternalOpen,
  resolveChatTarget,
  resolveCustomChatTarget,
  isAllowedCustomChatUrl,
  type ChatTarget,
} from './chatPolicy';
import { classifyChatStatus } from './chatPolicy';
import { verifyPublicEndpoint } from '../server/providers/ssrf';

const controllers = new Map<string, EmbeddedChatController>();
const configuredPartitions = new Set<string>();
/**
 * Системный UA каждой партиции до первой подмены. Нужен, чтобы «Как в системе»
 * честно вернул окружение, а не оставил прошлый spoofed UA в сессии.
 */
const systemUserAgents = new Map<string, string>();
/**
 * Последний видимый прямоугольник панели. `WebContentsView` создаётся скрытым и
 * без bounds, пока renderer не пришлёт rect — если переключить чат в тот момент,
 * когда bounds не идут (dropdown, свёрнутый док), страница остаётся пустой.
 * Кэш даёт новому view сразу встать туда же, где был предыдущий.
 */
const lastBounds = new Map<string, ChatBounds>();
/**
 * Тот же прямоугольник для чата, который ещё не открывался: панель имеет одну
 * и ту же геометрию независимо от выбранного сервиса, поэтому новый view может
 * встать на место предыдущего даже при первом открытии.
 */
let lastPanelBounds: ChatBounds | null = null;
/**
 * Номер текущей сессии открытия на чат. Асинхронная загрузка и применение
 * профиля от предыдущей сессии не должны публиковать состояние или трогать
 * уже новый view (гонки close/open).
 */
const generations = new Map<string, number>();

function nextGeneration(chatId: string): number {
  const next = (generations.get(chatId) ?? 0) + 1;
  generations.set(chatId, next);
  return next;
}

/**
 * Профиль подмены не должен задерживать первую загрузку: CDP-команды иногда
 * не отвечают (занятый debugger, старый Chromium), а пустой view без URL —
 * ровно то, что видит автор как «чат не прогружается». Ждём профиль максимум
 * 4 секунды и всё равно грузим страницу.
 */
function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise.catch(() => null),
    new Promise<null>(resolve => {
      const timer = setTimeout(() => resolve(null), ms);
      // Не держим event loop процессом Electron из-за диагностического таймера.
      if (typeof timer === 'object' && timer && 'unref' in timer) timer.unref();
    }),
  ]);
}

const HTTP_URLS = ['http://*/*', 'https://*/*'];

export interface OpenChatResult {
  ok: boolean;
  reason?: string;
}

export interface ChatBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ChatState {
  chatId: string;
  title: string;
  url: string;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
  visible: boolean;
  error?: string;
  status?: 'loading' | 'loaded' | 'login' | 'region-ban' | 'network' | 'error';
}

/** Дефолт main совпадает с пресетом UI, а не с отдельным списком констант. */
const FALLBACK_PROFILE = presetChatBrowserProfile('windows');

/** Терпимая копия профиля из renderer: main не доверяет форме. */
function sanitizeProfile(value: unknown): ChatBrowserProfile | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const preset =
    raw.preset === 'mac' || raw.preset === 'system' || raw.preset === 'custom'
      ? raw.preset
      : 'windows';
  const languages = Array.isArray(raw.languages)
    ? raw.languages.filter((item): item is string => typeof item === 'string' && !!item.trim()).slice(0, 8)
    : [...FALLBACK_PROFILE.languages];
  const str = (key: string, fallback: string, max: number) =>
    typeof raw[key] === 'string' && (raw[key] as string).trim()
      ? (raw[key] as string).trim().slice(0, max)
      : fallback;
  const num = (key: string, min: number, max: number, fallback: number) => {
    const n = typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? (raw[key] as number) : fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  return {
    preset,
    userAgent: typeof raw.userAgent === 'string' ? raw.userAgent.slice(0, 500) : '',
    platform: str('platform', FALLBACK_PROFILE.platform, 40),
    languages: languages.length > 0 ? languages : [...FALLBACK_PROFILE.languages],
    locale: str('locale', FALLBACK_PROFILE.locale, 20),
    timezone: str('timezone', FALLBACK_PROFILE.timezone, 60),
    screenWidth: num('screenWidth', 800, 5120, FALLBACK_PROFILE.screenWidth),
    screenHeight: num('screenHeight', 600, 2880, FALLBACK_PROFILE.screenHeight),
    availWidth: num('availWidth', 800, 5120, FALLBACK_PROFILE.availWidth),
    availHeight: num('availHeight', 600, 2880, FALLBACK_PROFILE.availHeight),
    colorDepth: num('colorDepth', 16, 48, FALLBACK_PROFILE.colorDepth),
    pixelRatio: num('pixelRatio', 1, 3, FALLBACK_PROFILE.pixelRatio),
    hardwareConcurrency: num('hardwareConcurrency', 2, 32, FALLBACK_PROFILE.hardwareConcurrency),
    deviceMemory: num('deviceMemory', 2, 64, FALLBACK_PROFILE.deviceMemory),
    webglVendor: str('webglVendor', FALLBACK_PROFILE.webglVendor, 120),
    webglRenderer: str('webglRenderer', FALLBACK_PROFILE.webglRenderer, 240),
    doNotTrack: raw.doNotTrack === true,
  };
}

const DEFAULT_PROFILE = sanitizeProfile(FALLBACK_PROFILE)!;

/** Ранняя подмена navigator/screen/WebGL в main world. */
function profileScript(profile: ChatBrowserProfile): string {
  const data = JSON.stringify({
    platform: profile.platform,
    languages: profile.languages,
    locale: profile.locale,
    timezone: profile.timezone,
    screenWidth: profile.screenWidth,
    screenHeight: profile.screenHeight,
    availWidth: profile.availWidth,
    availHeight: profile.availHeight,
    colorDepth: profile.colorDepth,
    pixelRatio: profile.pixelRatio,
    hardwareConcurrency: profile.hardwareConcurrency,
    deviceMemory: profile.deviceMemory,
    webglVendor: profile.webglVendor,
    webglRenderer: profile.webglRenderer,
    doNotTrack: profile.doNotTrack,
  });
  return `(() => {
    const p = ${data};
    const def = (obj, key, value) => { try { Object.defineProperty(obj, key, { get: () => value, configurable: true }); } catch {} };
    def(Navigator.prototype, 'platform', p.platform);
    def(Navigator.prototype, 'languages', Object.freeze(p.languages.slice()));
    def(Navigator.prototype, 'language', p.languages[0] || 'ru-RU');
    def(Navigator.prototype, 'hardwareConcurrency', p.hardwareConcurrency);
    def(Navigator.prototype, 'deviceMemory', p.deviceMemory);
    def(Navigator.prototype, 'webdriver', false);
    def(Navigator.prototype, 'doNotTrack', p.doNotTrack ? '1' : null);
    def(Screen.prototype, 'width', p.screenWidth);
    def(Screen.prototype, 'height', p.screenHeight);
    def(Screen.prototype, 'availWidth', p.availWidth);
    def(Screen.prototype, 'availHeight', p.availHeight);
    def(Screen.prototype, 'colorDepth', p.colorDepth);
    def(Screen.prototype, 'pixelDepth', p.colorDepth);
    def(window, 'devicePixelRatio', p.pixelRatio);
    const patch = (proto) => {
      if (!proto || !proto.getParameter) return;
      const original = proto.getParameter;
      proto.getParameter = function (param) {
        if (param === 37445) return p.webglVendor;
        if (param === 37446) return p.webglRenderer;
        return original.call(this, param);
      };
    };
    patch(window.WebGLRenderingContext && WebGLRenderingContext.prototype);
    patch(window.WebGL2RenderingContext && WebGL2RenderingContext.prototype);
  })();`;
}

/**
 * Один раз на партицию: разрешения и сетевые запреты. Глобальные обработчики
 * сессии нельзя ставить повторно — второй вызов перезаписал бы первый.
 */
function configureChatSession(partition: string): void {
  if (configuredPartitions.has(partition)) return;
  configuredPartitions.add(partition);

  const chatSession = session.fromPartition(partition);
  // Defensive: подставные сессии в unit-тестах не обязаны реализовывать геттер.
  const nativeUa = typeof chatSession.getUserAgent === 'function' ? chatSession.getUserAgent() : '';
  systemUserAgents.set(partition, nativeUa);
  chatSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    // «Копировать» в чате должен работать; чтение буфера, камера, микрофон,
    // уведомления и геолокация писателю не нужны.
    callback(permission === 'clipboard-sanitized-write');
  });
  chatSession.setPermissionCheckHandler(
    (_webContents, permission) => permission === 'clipboard-sanitized-write'
  );
  chatSession.webRequest.onBeforeRequest({ urls: HTTP_URLS }, (details, callback) => {
    try {
      if (!isAllowedChatNavigation(details.url)) {
        callback({ cancel: true });
        return;
      }
    } catch {
      callback({ cancel: true });
      return;
    }
    callback({});
  });
}

/** Гейты для webContents чата и его OAuth-попапов. */
function configureChatContents(contents: WebContents, controller: EmbeddedChatController): void {
  contents.setWindowOpenHandler(({ url }) => {
    if (!isAllowedChatPopup(url)) return { action: 'deny' };
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        parent: controller.owner,
        autoHideMenuBar: true,
        width: 560,
        height: 720,
        webPreferences: {
          partition: controller.partition,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webviewTag: false,
        },
      },
    };
  });

  contents.on('will-navigate', (event, url) => {
    if (!isAllowedChatNavigation(url)) event.preventDefault();
  });
  contents.on('will-redirect', (event, url) => {
    if (!isAllowedChatNavigation(url)) event.preventDefault();
  });
  contents.on('will-attach-webview', event => event.preventDefault());

  contents.on('did-create-window', child => {
    child.setMenuBarVisibility(false);
    configureChatContents(child.webContents, controller);
  });
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readBounds(value: unknown): ChatBounds | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const x = finiteOrNull(raw.x);
  const y = finiteOrNull(raw.y);
  const width = finiteOrNull(raw.width);
  const height = finiteOrNull(raw.height);
  if (x === null || y === null || width === null || height === null) return null;
  return { x, y, width, height };
}

class EmbeddedChatController {
  readonly owner: BrowserWindow;
  readonly view: WebContentsView;
  readonly partition: string;
  private visible = false;
  private lastError: string | null = null;
  private profile: ChatBrowserProfile;
  private debuggerAttached = false;
  /** Идентификаторы ранних скриптов подмены — их надо снимать при смене профиля. */
  private scriptIdentifiers: string[] = [];
  private disposed = false;
  private readonly generation: number;

  constructor(
    private readonly target: ChatTarget,
    owner: BrowserWindow,
    profile: ChatBrowserProfile = DEFAULT_PROFILE
  ) {
    this.generation = nextGeneration(target.id);
    this.owner = owner;
    this.partition = chatPartition(target.id);
    this.profile = profile;
    configureChatSession(this.partition);

    this.view = new WebContentsView({
      webPreferences: {
        partition: this.partition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
      },
    });
    this.owner.contentView.addChildView(this.view);
    this.view.setVisible(false);
    logLine(`chat: embed ${this.target.id} view=${this.view.webContents.id}`);

    configureChatContents(this.view.webContents, this);
    this.watchView();
  }

  /** Старт загрузки — после регистрации в `controllers` (иначе гейт isCurrent). */
  start(): void {
    void this.applyProfileAndLoad();
  }

  /** Применить профиль к сессии и загрузить стартовый адрес. */
  private async applyProfileAndLoad(): Promise<void> {
    // UA сессии ставится синхронно; CDP-подмена (client hints, timezone,
    // navigator) — только украшение и в Electron может не отвечать вовсе.
    // Ждать её перед первой загрузкой нельзя: пустой view без URL автор читает
    // как «чат не прогружается».
    this.applySessionProfile(this.profile);
    if (!this.isCurrent()) return;
    logLine(`chat: load start ${this.target.id} ${this.target.url}`);
    await this.view.webContents.loadURL(this.target.url).catch(error => {
      if (!this.isCurrent()) return;
      logLine(`chat: page load failed ${this.target.id}: ${error instanceof Error ? error.message : String(error)}`);
      this.pushState();
    });
    // Профиль применяем после старта загрузки: если debugger завис, страница уже
    // грузится и автор видит чат, а не пустую панель.
    if (this.isCurrent()) void this.applyProfile(this.profile, false);
    this.pushState();
  }

  /**
   * Представление браузера: UA и языки на сессии + ранняя подмена через CDP.
   * CDP выбран потому, что `Page.addScriptToEvaluateOnNewDocument` успевает до
   * скриптов страницы и не зависит от CSP; preload в isolated world их не видит.
   */
  /** Только UA на сессии и webContents: без CDP, чтобы не задерживать загрузку. */
  private applySessionProfile(profile: ChatBrowserProfile): void {
    this.profile = profile;
    const system = profile.preset === 'system';
    const ua = userAgentForChatProfile(profile);
    const chatSession = session.fromPartition(this.partition);
    const systemUa = systemUserAgents.get(this.partition) || '';
    if (system) {
      if (systemUa) chatSession.setUserAgent(systemUa);
      try {
        this.view.webContents.setUserAgent(systemUa || this.view.webContents.getUserAgent());
      } catch {
        /* webContents мог уже закрыться */
      }
    } else if (ua) {
      chatSession.setUserAgent(ua);
      try {
        this.view.webContents.setUserAgent(ua);
      } catch {
        /* webContents мог уже закрыться */
      }
    }
  }

  async applyProfile(profile: ChatBrowserProfile, reload: boolean): Promise<void> {
    this.profile = profile;
    if (!this.isCurrent()) return;
    const system = profile.preset === 'system';
    const ua = userAgentForChatProfile(profile);
    const platform = detectChatUaPlatform(profile);
    // UA переставляем и здесь: applyProfile вызывается и при смене профиля,
    // когда страница уже открыта.
    this.applySessionProfile(profile);
    try {
      if (!this.debuggerAttached) {
        this.view.webContents.debugger.attach('1.3');
        this.debuggerAttached = true;
      }
      const dbg = this.view.webContents.debugger;
      // Каждая CDP-команда ограничена: зависший debugger раньше задерживал
      // первую загрузку навсегда, и автор видел пустой view без URL.
      const dbgSend = async (method: string, params?: Record<string, unknown>) => {
        const result = await withDeadline(dbg.sendCommand(method, params), 500);
        if (result === null) {
          logLine(`chat: debugger timeout ${this.target.id} ${method}`);
        }
        return result;
      };
      await dbgSend('Page.enable');
      if (!this.isCurrent()) return;
      // Старые скрипты живут на все будущие документы: без снятия «Как в системе»
      // продолжал бы подменять navigator.platform после перезагрузки.
      for (const identifier of this.scriptIdentifiers.splice(0)) {
        await dbgSend('Page.removeScriptToEvaluateOnNewDocument', { identifier });
        if (!this.isCurrent()) return;
      }
      if (system) {
        await dbgSend('Emulation.setUserAgentOverride', { userAgent: '' });
        // Без locale сбрасывает перекрытие; пустой timezone/hardwareConcurrency —
        // документированные значения «вернуть системное».
        await dbgSend('Emulation.setLocaleOverride', {});
        await dbgSend('Emulation.setTimezoneOverride', { timezoneId: '' });
      } else {
        const effectiveUa = ua || this.view.webContents.getUserAgent();
        await dbgSend('Emulation.setUserAgentOverride', {
          userAgent: effectiveUa,
          acceptLanguage: profile.languages.join(','),
          platform: platform === 'mac' ? 'MacIntel' : 'Win32',
          userAgentMetadata: chatUserAgentMetadata(effectiveUa, platform),
        });
        if (!this.isCurrent()) return;
        await dbgSend('Emulation.setLocaleOverride', { locale: profile.locale });
        await dbgSend('Emulation.setTimezoneOverride', { timezoneId: profile.timezone });
        const added = (await dbgSend('Page.addScriptToEvaluateOnNewDocument', {
          source: profileScript(profile),
          runImmediately: true,
        })) as { identifier?: string } | null;
        if (added?.identifier) this.scriptIdentifiers.push(added.identifier);
      }
    } catch (error) {
      logLine(
        `chat: profile apply failed ${this.target.id}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    if (reload && this.isCurrent()) {
      const current = this.view.webContents.getURL() || this.target.url;
      void this.view.webContents.loadURL(current);
    }
  }

  /** Применить новый профиль к уже открытому чату. */
  updateProfile(profile: ChatBrowserProfile): void {
    void this.applyProfile(profile, true);
  }

  isDestroyed(): boolean {
    return this.disposed || this.owner.isDestroyed() || this.view.webContents.isDestroyed();
  }

  /**
   * Живая запись и номер сессии должны совпадать: закрытый view не должен
   * публиковать состояние и грузить страницу в уже открытый чат.
   */
  private isCurrent(): boolean {
    return (
      !this.disposed &&
      !this.owner.isDestroyed() &&
      !this.view.webContents.isDestroyed() &&
      controllers.get(this.target.id) === this &&
      generations.get(this.target.id) === this.generation
    );
  }

  /** Тот же профиль уже применён — повторная перезагрузка не нужна. */
  hasProfile(profile: ChatBrowserProfile): boolean {
    return JSON.stringify(this.profile) === JSON.stringify(profile);
  }

  /** Текущий адрес совпадает с целевым — повторная навигация не нужна. */
  hasUrl(url: string): boolean {
    if (this.isDestroyed()) return false;
    try {
      const current = this.view.webContents.getURL();
      return !!current && current.replace(/\/$/, '') === url.replace(/\/$/, '');
    } catch {
      return false;
    }
  }

  setBounds(bounds: ChatBounds): void {
    if (this.isDestroyed()) return;
    const zoom = this.owner.webContents.getZoomFactor();
    const [width, height] = this.owner.getContentSize();
    const x = Math.max(0, Math.min(width, Math.round(bounds.x * zoom)));
    const y = Math.max(0, Math.min(height, Math.round(bounds.y * zoom)));
    const w = Math.max(0, Math.min(width - x, Math.round(bounds.width * zoom)));
    const h = Math.max(0, Math.min(height - y, Math.round(bounds.height * zoom)));
    this.view.setBounds({ x, y, width: w, height: h });
    this.visible = w > 0 && h > 0;
    this.view.setVisible(this.visible);
    this.pushState();
  }

  hide(): void {
    if (this.isDestroyed()) return;
    this.visible = false;
    this.view.setVisible(false);
    this.pushState();
  }

  focus(): void {
    if (this.isDestroyed()) return;
    this.view.webContents.focus();
  }

  navigate(url: string): void {
    if (this.isDestroyed() || !isAllowedCustomChatUrl(url)) return;
    void this.view.webContents.loadURL(url).catch(error => {
      logLine(`chat: navigate failed ${this.target.id}: ${error instanceof Error ? error.message : String(error)}`);
      this.pushState();
    });
  }

  handleAction(action: unknown): void {
    if (typeof action !== 'string' || this.isDestroyed()) return;
    const contents = this.view.webContents;
    switch (action) {
      case 'back':
        if (contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
        break;
      case 'forward':
        if (contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
        break;
      case 'reload':
        if (contents.isLoading()) contents.stop();
        else contents.reload();
        break;
      case 'external': {
        const url = contents.getURL();
        if (isAllowedExternalOpen(url)) void shell.openExternal(url);
        break;
      }
      default:
        return;
    }
    this.pushState();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    logLine(`chat: dispose ${this.target.id}`);
    if (this.debuggerAttached && !this.view.webContents.isDestroyed()) {
      try {
        this.view.webContents.debugger.detach();
      } catch {
        /* debugger мог отвалиться сам */
      }
      this.debuggerAttached = false;
    }
    this.scriptIdentifiers = [];
    if (!this.owner.isDestroyed()) {
      this.owner.contentView.removeChildView(this.view);
    }
    if (!this.view.webContents.isDestroyed()) this.view.webContents.close();
    // Между закрытием и этой строкой чат могли открыть заново: удаляем только
    // свою запись, живую запись нового view не трогаем.
    if (controllers.get(this.target.id) === this) controllers.delete(this.target.id);
  }

  private watchView(): void {
    const contents = this.view.webContents;
    const push = () => this.pushState();
    contents.on('did-start-loading', () => {
      this.lastError = null;
      push();
    });
    contents.on('did-stop-loading', push);
    contents.on('did-finish-load', () => {
      if (!this.isCurrent()) return;
      logLine(
        `chat: loaded ${this.target.id} url=${contents.getURL()} title=${contents.getTitle().slice(0, 80)}`
      );
      push();
    });
    contents.on('did-navigate', push);
    contents.on('did-navigate-in-page', push);
    contents.on('page-title-updated', push);
    contents.on('did-fail-load', (_event, errorCode, description, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      this.lastError = `${description || 'Не удалось загрузить'} (${errorCode})`;
      logLine(`chat: did-fail-load ${this.target.id} ${errorCode} ${validatedURL}`);
      this.pushState();
    });
    contents.on('render-process-gone', (_event, details) => {
      logLine(`chat: renderer gone ${this.target.id} ${details.reason}`);
      this.pushState();
    });
  }

  private state(): ChatState {
    const contents = this.view?.webContents;
    if (!contents || contents.isDestroyed()) {
      return {
        chatId: this.target.id,
        title: this.target.name,
        url: this.target.url,
        canGoBack: false,
        canGoForward: false,
        loading: false,
        visible: this.visible,
      };
    }
    const title = contents.getTitle() || this.target.name;
    const url = contents.getURL() || this.target.url;
    const loading = contents.isLoading();
    return {
      chatId: this.target.id,
      title,
      url,
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
      loading,
      visible: this.visible,
      ...(this.lastError ? { error: this.lastError } : {}),
      status: classifyChatStatus({ title, url, loading, ...(this.lastError ? { error: this.lastError } : {}) }),
    };
  }

  private pushState(): void {
    if (!this.isCurrent()) return;
    this.owner.webContents.send('orihalk:chat-state', this.state());
  }
}

/** Создать (или переиспользовать) встроенный view. Показ — после `setChatBounds`. */
function openTarget(
  target: ChatTarget,
  owner: BrowserWindow,
  profile: ChatBrowserProfile | null,
  navigateIfExisting = false
): OpenChatResult {
  const existing = controllers.get(target.id);
  if (existing && !existing.isDestroyed()) {
    if (profile && !existing.hasProfile(profile)) existing.updateProfile(profile);
    if (navigateIfExisting && !existing.hasUrl(target.url)) existing.navigate(target.url);
    existing.focus();
    return { ok: true };
  }
  // Мёртвая запись от прошлой сессии не должна остаться в contentView.
  existing?.dispose();

  try {
    const controller = new EmbeddedChatController(target, owner, profile ?? DEFAULT_PROFILE);
    controllers.set(target.id, controller);
    // WebContentsView создаётся скрытым и без bounds. Пока renderer не пришлёт
    // rect (dropdown, свёрнутый док, переключение чата), ставим view туда, где
    // уже была панель: иначе страница остаётся пустой.
    const cached = lastBounds.get(target.id) ?? lastPanelBounds;
    if (cached) controller.setBounds(cached);
    controller.start();
    return { ok: true };
  } catch (error) {
    logLine(`chat: open failed ${target.id}: ${error instanceof Error ? error.message : String(error)}`);
    return {
      ok: false,
      reason: error instanceof Error ? error.message : 'Не удалось открыть встроенный чат.',
    };
  }
}

export function openChatView(
  chatId: string,
  owner: BrowserWindow,
  profile?: unknown
): OpenChatResult {
  const target = resolveChatTarget(chatId);
  if (!target) {
    logLine(`chat: unknown or app-only ${chatId}`);
    return {
      ok: false,
      reason: 'Этот чат открывается только на телефоне или в мессенджере — окно приложения ему не подходит.',
    };
  }
  return openTarget(target, owner, sanitizeProfile(profile));
}

/** Свой https-адрес в отдельном постоянном custom-профиле. */
export function openCustomChatView(url: string, owner: BrowserWindow, profile?: unknown): OpenChatResult {
  const target = resolveCustomChatTarget(url);
  if (!target) {
    return { ok: false, reason: 'Нужен безопасный https-адрес (без localhost и приватных сетей).' };
  }
  return openTarget(target, owner, sanitizeProfile(profile), true);
}

/** Поставить view в прямоугольник React-плейсхолдера и запомнить его для reuse. */
export function setChatBounds(chatId: string, bounds: ChatBounds): void {
  const boundsValue = readBounds(bounds);
  if (!boundsValue) return;
  lastBounds.set(chatId, boundsValue);
  lastPanelBounds = boundsValue;
  controllers.get(chatId)?.setBounds(boundsValue);
}

export function hideChatView(chatId: string): void {
  controllers.get(chatId)?.hide();
}

export function closeChatView(chatId: string): void {
  controllers.get(chatId)?.dispose();
}

/** webContents открытого чата — для управляемого канала (Qwen и т.п.). */
export function getChatView(chatId: string): WebContents | null {
  const controller = controllers.get(chatId);
  if (!controller || controller.isDestroyed()) return null;
  return controller.view.webContents;
}

/** Сфокусировать webContents; показом управляет только панель через bounds. */
export function focusChatView(chatId: string): boolean {
  const controller = controllers.get(chatId);
  if (!controller || controller.isDestroyed()) return false;
  controller.focus();
  return true;
}

/** Закрыть все встроенные чаты (выход из приложения). */
export function closeAllChatViews(): void {
  for (const controller of [...controllers.values()]) controller.dispose();
  controllers.clear();
}

const ENVIRONMENT_PROBE = `JSON.stringify((() => {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl');
  const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
  return {
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    languages: navigator.languages,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen: [screen.width, screen.height, screen.availWidth, screen.availHeight, screen.colorDepth],
    pixelRatio: devicePixelRatio,
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemory: navigator.deviceMemory,
    webdriver: navigator.webdriver,
    webglVendor: gl && ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : null,
    webglRenderer: gl && ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
    url: location.href,
  };
})())`;

/** Что реально видит страница чата; только для диагностической панели. */
export async function readChatEnvironment(chatId: string): Promise<Record<string, unknown> | null> {
  const controller = controllers.get(chatId);
  if (!controller || controller.isDestroyed()) return null;
  try {
    const result = await Promise.race([
      controller.view.webContents.executeJavaScript(ENVIRONMENT_PROBE, false),
      new Promise<null>(resolve => setTimeout(() => resolve(null), 2000)),
    ]);
    if (typeof result !== 'string') return null;
    const parsed = JSON.parse(result) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Сбросить на диск cookies/DOMStorage всех активных партиций перед выходом. */
export async function flushChatSessions(): Promise<void> {
  const partitions = new Set(configuredPartitions);
  for (const controller of controllers.values()) partitions.add(controller.partition);
  await Promise.allSettled(
    [...partitions].map(async partition => {
      const chatSession = session.fromPartition(partition);
      chatSession.flushStorageData();
      await chatSession.cookies.flushStore().catch(() => undefined);
    })
  );
}

/** Данные профиля: сколько cookies видит сессия. */
export async function chatProfileStats(chatIds: string[]): Promise<
  Array<{ id: string; cookies: number }>
> {
  const result: Array<{ id: string; cookies: number }> = [];
  for (const id of chatIds) {
    try {
      const partition = chatPartition(id);
      const cookies = await session.fromPartition(partition).cookies.get({});
      result.push({ id, cookies: cookies.length });
    } catch {
      result.push({ id, cookies: 0 });
    }
  }
  return result;
}

/** Удалить cookies и site data одного профиля; открытый view закрывается. */
export async function clearChatProfile(chatId: string): Promise<{ ok: boolean; reason?: string }> {
  try {
    controllers.get(chatId)?.dispose();
    const partition = chatPartition(chatId);
    const chatSession = session.fromPartition(partition);
    await chatSession.clearStorageData({
      storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage', 'filesystem'],
    });
    await chatSession.clearCache();
    await chatSession.clearAuthCache().catch(() => undefined);
    chatSession.flushStorageData();
    await chatSession.cookies.flushStore().catch(() => undefined);
    logLine(`chat: profile cleared ${chatId}`);
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logLine(`chat: profile clear failed ${chatId}: ${message}`);
    return { ok: false, reason: message };
  }
}

/** Удалить данные всех известных профилей (включая custom). */
export async function clearAllChatProfiles(chatIds: string[]): Promise<{ ok: boolean }> {
  await Promise.all(chatIds.map(id => clearChatProfile(id)));
  return { ok: true };
}

let registered = false;

/** IPC регистрируется один раз. Все действия — только из главного окна. */
export function registerChatIpc(getMainWindow: () => BrowserWindow | null): void {
  if (registered) return;
  registered = true;

  const isMainSender = (sender: WebContents): BrowserWindow | null => {
    const main = getMainWindow();
    return main && !main.isDestroyed() && sender === main.webContents ? main : null;
  };

  ipcMain.handle('orihalk:chat:open', (event, chatId: unknown, profile: unknown) => {
    const main = isMainSender(event.sender);
    if (!main) return { ok: false, reason: 'Открыть чат можно только из окна приложения.' };
    if (typeof chatId !== 'string' || !chatId.trim()) return { ok: false, reason: 'Чат не выбран.' };
    return openChatView(chatId, main, profile);
  });

  ipcMain.handle('orihalk:chat:open-custom', async (event, url: unknown, profile: unknown) => {
    const main = isMainSender(event.sender);
    if (!main) return { ok: false, reason: 'Открыть чат можно только из окна приложения.' };
    if (typeof url !== 'string' || !url.trim()) return { ok: false, reason: 'Адрес не задан.' };
    const target = resolveCustomChatTarget(url.trim());
    if (!target) {
      return {
        ok: false,
        reason: 'Нужен безопасный https-адрес (без localhost и приватных сетей).',
      };
    }
    const verdict = await verifyPublicEndpoint(target.url);
    if (!verdict.ok) {
      return {
        ok: false,
        reason: 'Адрес ведёт на приватный или недоступный узел.',
      };
    }
    return openCustomChatView(url.trim(), main, profile);
  });

  ipcMain.handle('orihalk:chat:navigate', async (event, chatId: unknown, url: unknown) => {
    if (!isMainSender(event.sender) || typeof chatId !== 'string') {
      return { ok: false, reason: 'Навигация доступна только из окна приложения.' };
    }
    if (typeof url !== 'string' || !isAllowedCustomChatUrl(url)) {
      return { ok: false, reason: 'Навигация разрешена только на безопасные https-адреса.' };
    }
    const verdict = await verifyPublicEndpoint(url);
    if (!verdict.ok) {
      return { ok: false, reason: 'Адрес ведёт на приватный или недоступный узел.' };
    }
    const controller = controllers.get(chatId);
    if (!controller || controller.isDestroyed()) return { ok: false, reason: 'Чат не открыт.' };
    controller.navigate(url);
    return { ok: true };
  });

  ipcMain.handle('orihalk:chat:environment', async (event, chatId: unknown) => {
    if (!isMainSender(event.sender) || typeof chatId !== 'string') return null;
    return readChatEnvironment(chatId);
  });

  ipcMain.handle('orihalk:chat:profiles', async (event, ids: unknown) => {
    if (!isMainSender(event.sender) || !Array.isArray(ids)) return [];
    const safe = ids.filter((id): id is string => typeof id === 'string' && !!id.trim());
    return chatProfileStats(safe).catch(() => []);
  });

  ipcMain.handle('orihalk:chat:forget', async (event, chatId: unknown) => {
    if (!isMainSender(event.sender) || typeof chatId !== 'string') {
      return { ok: false, reason: 'Недостаточно прав.' };
    }
    return clearChatProfile(chatId);
  });

  ipcMain.handle('orihalk:chat:forget-all', async (event, ids: unknown) => {
    if (!isMainSender(event.sender) || !Array.isArray(ids)) {
      return { ok: false };
    }
    const safe = ids.filter((id): id is string => typeof id === 'string' && !!id.trim());
    return clearAllChatProfiles(safe);
  });

  ipcMain.handle('orihalk:chat:external', async (event, chatId: unknown) => {
    if (!isMainSender(event.sender)) {
      return { ok: false, reason: 'Открыть чат можно только из окна приложения.' };
    }
    if (typeof chatId !== 'string' || !chatId.trim()) {
      return { ok: false, reason: 'Чат не выбран.' };
    }
    const target = resolveChatTarget(chatId);
    if (!target) {
      return { ok: false, reason: 'Этот чат не открывается как веб-страница.' };
    }
    try {
      await shell.openExternal(target.url);
      logLine(`chat: external ${target.id}`);
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logLine(`chat: external failed ${target.id}: ${message}`);
      return { ok: false, reason: `Не удалось открыть системный браузер: ${message}` };
    }
  });

  ipcMain.on('orihalk:chat:bounds', (event, chatId: unknown, bounds: unknown) => {
    if (!isMainSender(event.sender) || typeof chatId !== 'string') return;
    const parsed = readBounds(bounds);
    if (parsed) setChatBounds(chatId, parsed);
  });

  ipcMain.on('orihalk:chat:hide', (event, chatId: unknown) => {
    if (!isMainSender(event.sender) || typeof chatId !== 'string') return;
    hideChatView(chatId);
  });

  ipcMain.on('orihalk:chat:close', (event, chatId: unknown) => {
    if (!isMainSender(event.sender) || typeof chatId !== 'string') return;
    closeChatView(chatId);
  });

  ipcMain.on('orihalk:chat:action', (event, chatId: unknown, action: unknown) => {
    if (!isMainSender(event.sender) || typeof chatId !== 'string') return;
    if (action === 'close') {
      closeChatView(chatId);
      return;
    }
    controllers.get(chatId)?.handleAction(action);
  });
}
