#!/usr/bin/env node
/**
 * Локальный запуск «Орихалк Логоса» на рабочей станции.
 *
 * Одна логика на все обёртки: `orichalc.cmd` (Windows) и `orichalc.sh` (Linux)
 * делают ровно одно — находят `node` и вызывают этот файл с теми же
 * аргументами. Порты, флаги, коды возврата и автозапуск живут здесь: два пути
 * запуска разошлись бы на первой же правке.
 *
 * Сервер — `vite preview`, а не самодельный статик-сервер: SPA-fallback из
 * коробки, `dist` как есть, а `/api/*` приезжает из `vite-plugins/llmProxy.ts`
 * (`configurePreviewServer`) — одна реализация `/api` на dev и на локальный
 * запуск.
 *
 * Режимы:
 *   node launcher/orichalc.mjs                 — serve (по умолчанию)
 *   node launcher/orichalc.mjs --serve         — то же, явно
 *   node launcher/orichalc.mjs --rebuild       — пересобрать перед запуском
 *   node launcher/orichalc.mjs --update-deps   — `pnpm install` перед сборкой
 *   node launcher/orichalc.mjs --port 33000    — свой порт (важнее ports.json)
 *   node launcher/orichalc.mjs --open          — открыть окно приложения
 *   node launcher/orichalc.mjs --check         — только проверки, без сервера
 *   node launcher/orichalc.mjs --autostart install|remove
 *   node launcher/orichalc.mjs --service-run --vite <абс. путь> — режим службы (без pnpm)
 *
 * Порты — `launcher/ports.json`: основной 32103 и резерв 32123. Резерв — не
 * «просто второй порт»: установленная PWA привязана к origin, и об этом
 * говорится прямо и в консоли, и в карточке «О приложении».
 */
import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  installService,
  removeService,
  resolveServicePaths,
  restartService,
  serviceLogPath,
  serviceStatus,
} from './service.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const LAUNCHER_PATH = fileURLToPath(import.meta.url);
const OFFICIAL_REPOSITORY = 'https://github.com/pravinandrey-ui/orihalk_logos';

/** `git remote get-url` может вернуть https/ssh и `.git` — сравниваем смысл. */
function isOfficialRemote(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^git@github\.com:/, 'https://github.com/')
    .replace(/\.git$/, '')
    .replace(/\/$/, '');
  return cleaned === OFFICIAL_REPOSITORY;
}
const PORTS = JSON.parse(readFileSync(path.join(HERE, 'ports.json'), 'utf8'));
const PRIMARY_PORT = Number(PORTS.primary);
const FALLBACK_PORT = Number(PORTS.fallback);
const CONFIG_PATH = path.join(HERE, 'config.json');
const STATE_DIR = path.join(HERE, '.state');
const LOG_PATH = path.join(STATE_DIR, 'launcher.log');
const DIST_ENTRY = path.join(ROOT, 'dist', 'index.html');

/** Минимальная версия Node — та же, что в `package.json → engines.node`. */
const MIN_NODE_MAJOR = 22;

const argv = process.argv.slice(2);
const hasFlag = name => argv.includes(name);
const flagValue = name => {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
};

const requestedPort = Number(flagValue('--port') || process.env.APP_PORT || 0);
const checkOnly = hasFlag('--check');
const installMode = hasFlag('--install');
const updateMode = hasFlag('--update');
const background = hasFlag('--background');
const logsMode = hasFlag('--logs');
const noOpen = hasFlag('--no-open');
const serviceAction = hasFlag('--service') ? flagValue('--service') : null;
// Внутренний режим userspace-службы: pnpm не нужен, vite запускается
// напрямую по абсолютному пути из --vite (см. service.mjs).
const serviceRun = hasFlag('--service-run');
const serviceVitePath = flagValue('--vite');
const autostartAction = hasFlag('--autostart') ? flagValue('--autostart') : null;
let rebuild = hasFlag('--rebuild') || installMode || updateMode;
let updateDeps = hasFlag('--update-deps') || installMode || updateMode;
const openWindow = (hasFlag('--open') || installMode) && !noOpen;

/** Строка статуса: ровно одна строка на факт, без «начинаю…» и баннеров. */
function line(text) {
  console.log(text);
}

function fail(text) {
  console.error(text);
}

/** Журнал запусков: `launcher/.state/launcher.log` (каталог в `.gitignore`). */
function log(message) {
  try {
    mkdirSync(STATE_DIR, { recursive: true });
    appendFileSync(LOG_PATH, `[${new Date().toISOString()}] ${message}\n`, 'utf8');
  } catch {
    /* журнал — удобство, а не условие запуска */
  }
}

/** Единая точка установки службы: абсолютные пути и PATH считаются один раз. */
function installOrReport(port) {
  const paths = resolveServicePaths(ROOT);
  if (!paths.ok) return { ok: false, message: paths.error };
  return installService({
    nodePath: paths.nodePath,
    launcherPath: LAUNCHER_PATH,
    vitePath: paths.vitePath,
    root: paths.root,
    pathEnv: paths.pathEnv,
    port,
  });
}

// ─── 1. Node ───────────────────────────────────────────────────────────────
const nodeMajor = Number(process.versions.node.split('.')[0]);
if (nodeMajor < MIN_NODE_MAJOR) {
  fail(
    `Node ${process.versions.node} не подходит: нужен Node ${MIN_NODE_MAJOR} или новее.\n` +
      'Поставьте LTS с https://nodejs.org и повторите запуск.'
  );
  process.exit(1);
}
line(`Node ${process.versions.node} ✓`);

const isWindows = process.platform === 'win32';

// ─── 2. Служба, журнал и автозапуск (до pnpm: им он не нужен) ─────────────
if (serviceAction) {
  const result =
    serviceAction === 'install'
      ? installOrReport()
      : serviceAction === 'remove'
        ? removeService()
        : serviceAction === 'restart'
          ? restartService()
          : serviceAction === 'status'
            ? serviceStatus()
            : { ok: false, message: 'Использование: --service install|remove|restart|status' };
  if (result.ok === false) fail(result.message);
  else line(result.message);
  process.exit(result.ok === false ? 1 : 0);
}

if (logsMode) {
  const logPath = serviceLogPath();
  if (!existsSync(logPath)) {
    fail(`Журнала ещё нет: ${logPath}`);
    process.exit(1);
  }
  const opener = isWindows ? 'notepad' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = isWindows ? [logPath] : process.platform === 'darwin' ? ['-t', logPath] : [logPath];
  // `notepad` держит консоль открытой, пока пользователь не закроет файл:
  // просмотр журнала не должен блокировать сам лаунчер.
  let failed = false;
  const viewer = spawn(opener, args, { stdio: 'ignore', detached: true, windowsHide: isWindows });
  await new Promise(resolve => {
    viewer.once('spawn', () => resolve());
    viewer.once('error', error => {
      fail(`Не удалось открыть журнал: ${error.message}`);
      failed = true;
      resolve();
    });
  });
  viewer.unref();
  process.exit(failed ? 1 : 0);
}

if (autostartAction) {
  process.exit(handleAutostart(autostartAction) ? 0 : 1);
}

// ─── 3. Пакетный менеджер ─────────────────────────────────────────────────
function tryRun(command, args) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8' });
  return result.status === 0 ? (result.stdout || '').trim() : null;
}

/**
 * pnpm → `corepack pnpm` → инструкция. Тихо ставить менеджер из реестра нельзя:
 * лок и `pnpm-workspace.yaml` — часть проекта, и версия обязана быть той, что в
 * `packageManager`.
 */
function resolvePnpm() {
  const direct = tryRun(isWindows ? 'pnpm.cmd' : 'pnpm', ['--version']);
  if (direct) return { command: isWindows ? 'pnpm.cmd' : 'pnpm', prefix: [], version: direct };
  const corepack = tryRun(isWindows ? 'corepack.cmd' : 'corepack', ['pnpm', '--version']);
  if (corepack) {
    return { command: isWindows ? 'corepack.cmd' : 'corepack', prefix: ['pnpm'], version: corepack };
  }
  return null;
}

// Служба запускает vite напрямую по абсолютному пути — разрешать pnpm через
// её урезанный PATH не нужно и опасно: этот поиск мог найти чужую версию.
const pnpm = serviceRun ? null : resolvePnpm();
if (!serviceRun) {
  if (!pnpm) {
    fail(
      'pnpm не найден. Включите его один раз и повторите запуск:\n' +
        '  corepack enable && corepack prepare pnpm@10 --activate\n' +
        'Подробности — docs/LAUNCHER.md.'
    );
    process.exit(1);
  }
  line(`pnpm ${pnpm.version} ✓`);
  log(`Node ${process.versions.node}, pnpm ${pnpm.version}`);
} else {
  log(`service-run: Node ${process.versions.node}, vite ${serviceVitePath || 'по умолчанию'}`);
}

/** Запуск pnpm-скрипта синхронно (установка, сборка). */
function runPnpm(args) {
  const result = spawnSync(pnpm.command, [...pnpm.prefix, ...args], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  return result.status === 0;
}

// ─── 3. Порты ─────────────────────────────────────────────────────────────
/** Занят ли порт на этой машине. */
function portBusy(port) {
  return new Promise(resolve => {
    const probe = net.createServer();
    probe.once('error', error => {
      resolve(error && error.code === 'EADDRINUSE');
    });
    probe.once('listening', () => probe.close(() => resolve(false)));
    probe.listen(port, '127.0.0.1');
  });
}

async function resolvePort() {
  const candidates = requestedPort ? [requestedPort] : [PRIMARY_PORT, FALLBACK_PORT];
  for (const port of candidates) {
    if (!(await portBusy(port))) return { port, busy: candidates.filter(p => p !== port) };
  }
  return { port: null, busy: candidates };
}

function portError(busyPorts) {
  const list = busyPorts.join(' и ');
  return [
    `Порты ${list} заняты — запускать некуда.`,
    '',
    'Что делать:',
    `  1. Освободите порт: закройте прежний запуск или найдите процесс (Windows: netstat -ano | findstr ${busyPorts[0]}; Linux: ss -ltnp | grep ${busyPorts[0]}).`,
    '  2. Или задайте свой порт: launcher/orichalc.cmd --port 33000 (или APP_PORT=33000).',
    '',
    `Важно: установленное приложение привязано к своему адресу — http://localhost:${PRIMARY_PORT}.`,
    'Если сервер поднят на другом порту, установленная копия не откроется:',
    `поставьте приложение заново с того адреса, на котором подняли сервер.`,
  ].join('\n');
}

// ─── 4. Автозапуск ────────────────────────────────────────────────────────
const AUTOSTART_LINUX = path.join(
  os.homedir(),
  '.config',
  'autostart',
  'orichalc-logos.desktop'
);

function linuxAutostartEntry() {
  const wrapper = path.join(HERE, 'orichalc.sh');
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Орихалк Логос',
    'Comment=Локальный сервер рабочего пространства автора',
    `Exec="${wrapper}"`,
    `Path=${ROOT}`,
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
}

/**
 * Windows: ярлык в папке «Автозагрузка» создаётся PowerShell'ом — это
 * единственный штатный способ, внешних зависимостей не нужно. Ошибка
 * PowerShell'а печатается как есть: врать «готово» нельзя.
 */
function installWindowsAutostart() {
  const wrapper = path.join(HERE, 'orichalc.cmd');
  const startup = path.join(
    process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
    'Microsoft',
    'Windows',
    'Start Menu',
    'Programs',
    'Startup',
    'orichalc-logos.lnk'
  );
  const script = [
    '$ws = New-Object -ComObject WScript.Shell;',
    `$sc = $ws.CreateShortcut('${startup.replace(/'/g, "''")}');`,
    `$sc.TargetPath = '${wrapper.replace(/'/g, "''")}';`,
    `$sc.WorkingDirectory = '${ROOT.replace(/'/g, "''")}';`,
    '$sc.WindowStyle = 7;',
    '$sc.Save();',
  ].join(' ');
  const result = spawnSync(
    'powershell',
    ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', script],
    { encoding: 'utf8' }
  );
  if (result.status !== 0) {
    fail(`Не удалось создать ярлык автозапуска: ${(result.stderr || '').trim()}`);
    return false;
  }
  return true;
}

function removeWindowsAutostart() {
  const startupFile = path.join(
    process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
    'Microsoft',
    'Windows',
    'Start Menu',
    'Programs',
    'Startup',
    'orichalc-logos.lnk'
  );
  if (!existsSync(startupFile)) return true;
  const result = spawnSync('powershell', ['-NoProfile', '-Command', `Remove-Item -LiteralPath '${startupFile.replace(/'/g, "''")}'`], { encoding: 'utf8' });
  if (result.status !== 0) {
    fail(`Не удалось удалить ярлык автозапуска: ${(result.stderr || '').trim()}`);
    return false;
  }
  return true;
}

function handleAutostart(action) {
  if (action !== 'install' && action !== 'remove') {
    fail('Использование: --autostart install | --autostart remove');
    return false;
  }
  if (isWindows) {
    if (action === 'install') {
      const ok = installWindowsAutostart();
      if (ok) line('Автозапуск ✓ (ярлык в «Автозагрузке» Windows)');
      return ok;
    }
    const ok = removeWindowsAutostart();
    if (ok) line('Автозапуск снят ✓');
    return ok;
  }
  if (action === 'install') {
    try {
      mkdirSync(path.dirname(AUTOSTART_LINUX), { recursive: true });
      writeFileSync(AUTOSTART_LINUX, linuxAutostartEntry(), 'utf8');
      line(`Автозапуск ✓ ${AUTOSTART_LINUX}`);
      return true;
    } catch (error) {
      fail(`Не удалось записать файл автозапуска: ${error.message}`);
      return false;
    }
  }
  try {
    if (existsSync(AUTOSTART_LINUX)) rmSync(AUTOSTART_LINUX);
    line('Автозапуск снят ✓');
    return true;
  } catch (error) {
    fail(`Не удалось удалить файл автозапуска: ${error.message}`);
    return false;
  }
}

// ─── 5. Сборка и зависимости ──────────────────────────────────────────────
function ensureDependencies() {
  if (!updateDeps) return true;
  if (!pnpm) {
    fail('pnpm недоступен в режиме службы: установите зависимости из консоли (pnpm install).');
    return false;
  }
  line('Установка зависимостей…');
  if (!runPnpm(['install', '--frozen-lockfile'])) {
    fail('pnpm install не удался. Проверьте лок: docs/LAUNCHER.md.');
    return false;
  }
  line('Зависимости ✓');
  return true;
}

/**
 * Пересборка в `dist.next` с атомарной заменой: Vite очищает `outDir` в начале,
 * поэтому сборка поверх работающего `dist` оставляла бы пустое приложение при
 * любой ошибке после очистки. Старый `dist` отдаётся до последнего момента.
 */
function renameWithRetry(from, to) {
  // Windows: работающий preview/антивирус/индексатор могут держать каталог
  // несколько сотен миллисекунд. Повторяем только EPERM/EBUSY, остальное — сразу.
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      const code = error && typeof error === 'object' ? error.code : undefined;
      if (code !== 'EPERM' && code !== 'EBUSY') throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  renameSync(from, to);
}

function buildAtomically() {
  const dist = path.join(ROOT, 'dist');
  const next = path.join(ROOT, 'dist.next');
  const prev = path.join(ROOT, 'dist.prev');
  rmSync(next, { recursive: true, force: true });
  try {
    if (!runPnpm(['run', 'build', '--', '--outDir', 'dist.next'])) {
      rmSync(next, { recursive: true, force: true });
      fail('Сборка не удалась: старый `dist` не тронут.');
      return false;
    }
    if (!existsSync(path.join(next, 'index.html'))) {
      rmSync(next, { recursive: true, force: true });
      fail('Сборка не создала dist.next/index.html: старый `dist` не тронут.');
      return false;
    }
    rmSync(prev, { recursive: true, force: true });
    if (existsSync(dist)) renameWithRetry(dist, prev);
    renameWithRetry(next, dist);
    return true;
  } catch (error) {
    rmSync(next, { recursive: true, force: true });
    fail(`Пересборка не удалась: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

function ensureBuild() {
  const hasDist = existsSync(DIST_ENTRY);
  if (hasDist && !rebuild) {
    line('Сборка ✓ (dist уже собран, --rebuild — пересобрать)');
    return true;
  }
  if (!pnpm) {
    fail('В режиме службы сборка недоступна: соберите dist из консоли (pnpm run build).');
    return false;
  }
  const started = Date.now();
  line(hasDist ? 'Пересборка (атомарно)…' : 'Сборка…');
  const built = hasDist ? buildAtomically() : runPnpm(['run', 'build']);
  if (!built) {
    if (!hasDist) fail('Сборка не удалась: текст ошибки выше.');
    return false;
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(1).replace('.', ',');
  line(`Сборка ${seconds} с ✓`);
  return true;
}

// ─── 6. Окно приложения ───────────────────────────────────────────────────
/**
 * Окно приложения без вкладок и адресной строки: `--app=` поддерживают Chrome и
 * Edge. Другого браузера с режимом приложения на машине может не быть — тогда
 * молча открываем обычный адрес, а не делаем вид, что окно открыто.
 */
function openAppWindow(url) {
  const candidates = isWindows
    ? [
        'chrome',
        'msedge',
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      ]
    : ['google-chrome', 'chromium', 'microsoft-edge', 'chromium-browser'];
  for (const candidate of candidates) {
    const args = candidate.includes('msedge') || candidate.includes('edge')
      ? [`--app=${url}`, '--no-first-run']
      : [`--app=${url}`];
    const result = spawnSync(candidate, args, { stdio: 'ignore', detached: true });
    if (result.error) continue;
    return true;
  }
  const opener = isWindows ? 'start' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawnSync(opener, [url], { stdio: 'ignore', shell: isWindows });
  return false;
}

async function waitForServer(port, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  // Именно health-endpoint приложения, а не «любой 200»: на порту мог оказаться
  // чужой сервер, и установка отрапортовала бы успех не тому процессу.
  const url = `http://localhost:${port}/api/health`;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { method: 'GET' });
      if (response.ok) {
        const health = await response.json().catch(() => null);
        if (health?.ok === true) return true;
      }
    } catch {
      /* сервер ещё поднимается */
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  return false;
}

// ─── 7. Режимы ────────────────────────────────────────────────────────────
const busyPorts = await resolvePort();
if (checkOnly) {
  line(
    busyPorts.port
      ? `Порт ${busyPorts.port} свободен ✓`
      : `Порты ${busyPorts.busy.join(' и ')} заняты ✗`
  );
  process.exit(busyPorts.port ? 0 : 1);
}

if (!busyPorts.port) {
  fail(portError(busyPorts.busy));
  process.exit(1);
}

const port = busyPorts.port;
if (port !== PRIMARY_PORT) {
  line(
    `Порт ${PRIMARY_PORT} занят — поднимаю на ${port}.\n` +
      `Установленное приложение живёт на http://localhost:${PRIMARY_PORT} и по этому адресу не откроется.`
  );
  log(`резервный порт ${port} (основной ${PRIMARY_PORT} занят)`);
}

if (updateMode) {
  const remote = tryRun('git', ['remote', 'get-url', 'origin']);
  if (!remote || !isOfficialRemote(remote)) {
    fail(
      `Обновление отменено: origin = ${remote || 'не задан'}, ` +
        `а официальный репозиторий — ${OFFICIAL_REPOSITORY}.`
    );
    process.exit(1);
  }
  const dirty = tryRun('git', ['status', '--porcelain']);
  if (dirty) {
    fail('Обновление отменено: в рабочей копии есть локальные изменения. Сначала закоммитьте или уберите их.');
    process.exit(1);
  }
  const pull = spawnSync('git', ['pull', '--ff-only'], { cwd: ROOT, stdio: 'inherit' });
  if (pull.status !== 0) {
    fail('git pull --ff-only не удался; обновление остановлено.');
    process.exit(1);
  }
}

if (!ensureDependencies()) process.exit(1);
if (!ensureBuild()) process.exit(1);

if (updateMode) {
  const status = serviceStatus();
  if (status.installed) {
    const restarted = restartService();
    line(restarted.ok ? restarted.message : `Служба не перезапустилась: ${restarted.message}`);
  }
  line('Обновление готово.');
  process.exit(0);
}

// Выбранный порт — состояние машины, а не проекта (`launcher/config.json` в
// `.gitignore`): по нему видно, на чём поднят сервер, если окно закрыли.
try {
  mkdirSync(HERE, { recursive: true });
  writeFileSync(
    CONFIG_PATH,
    `${JSON.stringify({ port, url: `http://localhost:${port}`, updatedAt: new Date().toISOString() }, null, 2)}\n`,
    'utf8'
  );
} catch {
  /* конфиг — удобство, а не условие запуска */
}

const url = `http://localhost:${port}`;
line(`Открыто: ${url}`);
log(`serve ${port}`);

if (installMode) {
  const installed = installOrReport(port);
  if (!installed.ok) {
    fail(installed.message);
    process.exit(1);
  }
  line(installed.message);
  const ready = await waitForServer(port);
  if (!ready) {
    fail(`Служба установлена, но сервер не ответил за 45 с. Журнал: --logs`);
    process.exit(1);
  }
  if (!noOpen) openAppWindow(url);
  line('Готово: приложение запускается как служба, консоль больше не нужна.');
  process.exit(0);
}

if (background) {
  mkdirSync(STATE_DIR, { recursive: true });
  const logFd = openSync(LOG_PATH, 'a');
  const child = spawn(
    process.execPath,
    [LAUNCHER_PATH, '--serve', '--no-open', '--port', String(port)],
    {
      cwd: ROOT,
      detached: true,
      stdio: ['ignore', logFd, logFd],
      windowsHide: true,
    }
  );
  child.unref();
  log(`background ${port}`);
  const ready = await waitForServer(port);
  if (!ready) {
    fail(`Фоновый сервер не ответил за 45 с. Журнал: ${LOG_PATH}`);
    process.exit(1);
  }
  if (openWindow) openAppWindow(url);
  line(`Фон: ${url}`);
  process.exit(0);
}

/**
 * В службе запускаем vite напрямую: ни pnpm, ни npm-скрипты, ни PATH оболочки.
 * `serviceVitePath` пишется при установке службы абсолютным путём; fallback —
 * для ручного `--service-run` из консоли.
 */
const viteEntry = serviceVitePath || path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
const server = serviceRun
  ? spawn(process.execPath, [viteEntry, 'preview', '--port', String(port), '--strictPort'], {
      cwd: ROOT,
      stdio: 'inherit',
    })
  : spawn(
      pnpm.command,
      [...pnpm.prefix, 'run', 'preview', '--', '--port', String(port), '--strictPort'],
      { cwd: ROOT, stdio: 'inherit' }
    );

server.on('exit', code => {
  log(`server exit ${code}`);
  process.exit(code ?? 0);
});

if (openWindow) {
  void waitForServer(port).then(ready => {
    if (!ready) {
      fail('Сервер не ответил за 45 с — окно не открываю. Смотрите вывод выше.');
      return;
    }
    const appWindow = openAppWindow(url);
    if (!appWindow) line('Режим приложения недоступен — открыт обычный адрес в браузере.');
  });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.kill(signal);
    process.exit(0);
  });
}
