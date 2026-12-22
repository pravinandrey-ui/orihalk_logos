/**
 * Нативная оболочка «Орихалк Логоса» (Electron).
 *
 * Окно открывает тот же локальный сервер, что и лаунчер: статика `dist` и
 * `/api/*` из `vite-plugins/llmProxy`. Никакого `nodeIntegration` в окне нет;
 * страница считает, что работает в обычном браузере.
 *
 * **Обновления — только с официального репозитория.** Меню «Проверить
 * обновления» ходит в GitHub API, проверяет `html_url` релиза и каждый
 * `browser_download_url` на префикс `pravinandrey-ui/orihalk_logos`, и только
 * после этого предлагает открыть страницу релиза. Скачивание и установка —
 * вручную: без подписи автоматическая подмена файла была бы доверием на слово.
 */
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  shell,
  type MenuItemConstructorOptions,
} from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { startDesktopServer, type DesktopServer } from './server';
import { closeAllChatViews, flushChatSessions, registerChatIpc } from './chatWindows';
import { logLine } from './log';
import { abortAllQwenRuns, registerQwenIpc } from './qwenIpc';
import { externalHttpUrl, isAllowedNavigation } from './navigationGuard';
import {
  APP_ID,
  resolveWindowIconPath,
  WINDOW_TITLE,
} from './appIdentity';
import {
  isNewer,
  isOfficialReleasePage,
  isOfficialReleaseUrl,
  REPOSITORY_URL,
  RELEASES_URL,
  UPDATE_API,
} from './updateGuard';

const APP_PORT = 32103;

let mainWindow: BrowserWindow | null = null;
let desktopServer: DesktopServer | null = null;
let quitting = false;

interface GitHubRelease {
  tag_name?: unknown;
  html_url?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: Array<{ browser_download_url?: unknown }>;
}

async function checkUpdates(manual: boolean): Promise<void> {
  if (process.env.ORICHALC_DISABLE_UPDATES === '1') return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(UPDATE_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'orihalc-logos-desktop',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!response.ok) throw new Error(`GitHub ответил ${response.status}`);
    const release = (await response.json()) as GitHubRelease;
    const tag = typeof release.tag_name === 'string' ? release.tag_name : '';
    const htmlUrl = typeof release.html_url === 'string' ? release.html_url : '';
    const assets = Array.isArray(release.assets) ? release.assets : [];

    // Проверка источника: страница релиза и каждый файл — только официальный
    // репозиторий. Даже если API вернул что-то иное, мы это не покажем.
    const officialPage = isOfficialReleasePage(htmlUrl, tag);
    const officialAssets = assets.every(asset => {
      const url = typeof asset.browser_download_url === 'string' ? asset.browser_download_url : '';
      return url === '' || isOfficialReleaseUrl(url);
    });
    if (!tag || release.draft === true || release.prerelease === true || !officialPage || !officialAssets) {
      throw new Error('Релиз не прошёл проверку официального репозитория');
    }

    if (isNewer(tag, app.getVersion())) {
      const { response: choice } = await dialog.showMessageBox({
        type: 'info',
        title: 'Доступно обновление',
        message: `Версия ${tag.replace(/^v/, '')} доступна`,
        detail: `Текущая версия — ${app.getVersion()}. Скачать можно со страницы официального релиза.`,
        buttons: ['Открыть релиз', 'Позже'],
        defaultId: 0,
        cancelId: 1,
      });
      if (choice === 0) await shell.openExternal(htmlUrl);
    } else if (manual) {
      await dialog.showMessageBox({
        type: 'info',
        title: 'Обновлений нет',
        message: `Установлена последняя версия: ${app.getVersion()}`,
        buttons: ['ОК'],
      });
    }
  } catch (error) {
    clearTimeout(timer);
    logLine(`update check failed: ${error instanceof Error ? error.message : String(error)}`);
    if (manual) {
      await dialog.showMessageBox({
        type: 'warning',
        title: 'Проверка не удалась',
        message: 'Не удалось проверить обновления',
        detail: `Проверьте подключение. Обновления публикуются только в ${REPOSITORY_URL}.`,
        buttons: ['ОК'],
      });
    }
  }
}

function buildMenu(): void {
  const isMac = process.platform === 'darwin';
  // На Windows и Linux меню «Файл / Правка / Вид / Помощь» — лишняя полоса
  // Electron над интерфейсом: все нужные действия есть в самом приложении.
  // На macOS системное меню приложения оставляем: без него не работают
  // стандартные сочетания клавиш (копирование, вставка, отмена).
  if (!isMac) {
    Menu.setApplicationMenu(null);
    return;
  }
  const template: MenuItemConstructorOptions[] = [
    { role: 'appMenu' as const },
    {
      label: 'Файл',
      submenu: [
        {
          label: 'Проверить обновления',
          click: () => {
            void checkUpdates(true);
          },
        },
        { type: 'separator' },
        { role: 'close' },
      ],
    },
    { role: 'editMenu', label: 'Правка' },
    { role: 'viewMenu', label: 'Вид' },
    {
      label: 'Помощь',
      submenu: [
        {
          label: 'Репозиторий',
          click: () => {
            void shell.openExternal(REPOSITORY_URL);
          },
        },
        {
          label: 'Релизы',
          click: () => {
            void shell.openExternal(RELEASES_URL);
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow(): Promise<void> {
  const icon = resolveWindowIconPath({
    isPackaged: app.isPackaged,
    platform: process.platform,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
  });
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 620,
    title: WINDOW_TITLE,
    ...(icon ? { icon } : {}),
    backgroundColor: '#faf9f7',
    show: false,
    autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
      spellcheck: true,
      // Прогон и автосохранение должны продолжаться в свёрнутом окне: Chromium
      // иначе душит таймеры скрытой страницы до раза в минуту.
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const allowedOrigin = `http://127.0.0.1:${APP_PORT}`;
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const external = externalHttpUrl(url);
    if (external) void shell.openExternal(external);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url, allowedOrigin)) event.preventDefault();
  });
  mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
    logLine(`load failed: ${code} ${description} ${url}`);
  });
  // Краш рендерера раньше выглядел как зависшее приложение без диагностики.
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    logLine(`renderer gone: ${details.reason} (${details.exitCode})`);
    void dialog
      .showMessageBox({
        type: 'error',
        title: 'Окно приложения остановилось',
        message: 'Интерфейс перестал отвечать.',
        detail: `Причина: ${details.reason}. Журнал: ${path.join(app.getPath('userData'), 'desktop.log')}`,
        buttons: ['Перезагрузить', 'Закрыть'],
        defaultId: 0,
        cancelId: 1,
      })
      .then(({ response }) => {
        if (response === 0) mainWindow?.reload();
        else app.quit();
      });
  });

  await mainWindow.loadURL(allowedOrigin);
}

async function boot(): Promise<void> {
  buildMenu();
  registerChatIpc(() => mainWindow);
  registerQwenIpc(() => mainWindow);
  const distRoot = path.join(app.getAppPath(), 'dist');
  // Понятный отказ вместо окна с текстом `dist` — до старта сервера.
  if (!existsSync(path.join(distRoot, 'index.html'))) {
    logLine(`dist missing: ${distRoot}`);
    await dialog.showMessageBox({
      type: 'error',
      title: 'Сборка не найдена',
      message: 'В приложении отсутствует собранная версия интерфейса.',
      detail: `Ожидался файл ${path.join(distRoot, 'index.html')}. Переустановите приложение или пересоберите его.`,
      buttons: ['ОК'],
    });
    app.quit();
    return;
  }
  try {
    desktopServer = await startDesktopServer({ root: distRoot, port: APP_PORT });
    logLine(`server started on ${APP_PORT}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logLine(`server failed: ${message}`);
    await dialog.showMessageBox({
      type: 'error',
      title: 'Не удалось запустить',
      message: `Порт ${APP_PORT} занят или сборка dist отсутствует`,
      detail: `${message}\n\nЗакройте другой экземпляр приложения или локальный лаунчер и повторите запуск.`,
      buttons: ['ОК'],
    });
    app.quit();
    return;
  }

  await createWindow();
  // Автопроверку делает рендерер: он знает тумблер «Автоматически проверять»
  // и не создаёт второй запрос к GitHub. Main оставляет ручную проверку из меню.

}

// Windows связывает окно и ярлык по AppUserModelId; значение то же, что
// `appId` в electron-builder.yml (иначе на панели задач появляется второй значок).
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    // Повторный клик по иконке должен показать окно, даже если оно было
    // свёрнуто или закрыто, а процесс остался жив.
    if (!mainWindow) {
      void createWindow();
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
    mainWindow.moveTop();
  });

  app.whenReady().then(() => {
    void boot();
    app.on('activate', () => {
      if (!mainWindow) {
        void createWindow();
        return;
      }
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', event => {
    if (quitting) return;
    quitting = true;
    event.preventDefault();
    abortAllQwenRuns();
    // cookies/DOMStorage сначала сбрасываем на диск, потом закрываем view:
    // иначе быстрый выход после входа в чат мог потерять авторизацию.
    void flushChatSessions().finally(() => {
      closeAllChatViews();
      if (desktopServer) {
        void desktopServer.close();
        desktopServer = null;
      }
      app.quit();
    });
  });
}
