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
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PORTS = JSON.parse(readFileSync(path.join(HERE, 'ports.json'), 'utf8'));
const PRIMARY_PORT = Number(PORTS.primary);
const FALLBACK_PORT = Number(PORTS.fallback);
const CONFIG_PATH = path.join(HERE, 'config.json');
const STATE_DIR = path.join(HERE, '.state');
const LOG_PATH = path.join(STATE_DIR, 'launcher.log');
const DIST_ENTRY = path.join(ROOT, 'dist', 'index.html');

/** Минимальная версия Node — та же, что в `package.json → engines.node`. */
const MIN_NODE_MAJOR = 20;

const argv = process.argv.slice(2);
const hasFlag = name => argv.includes(name);
const flagValue = name => {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
};

const requestedPort = Number(flagValue('--port') || process.env.APP_PORT || 0);
const checkOnly = hasFlag('--check');
const rebuild = hasFlag('--rebuild');
const updateDeps = hasFlag('--update-deps');
const openWindow = hasFlag('--open');
const autostartAction = hasFlag('--autostart') ? flagValue('--autostart') : null;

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

// ─── 2. Пакетный менеджер ─────────────────────────────────────────────────
const isWindows = process.platform === 'win32';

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

const pnpm = resolvePnpm();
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
  line('Установка зависимостей…');
  if (!runPnpm(['install', '--frozen-lockfile'])) {
    fail('pnpm install не удался. Проверьте лок: docs/LAUNCHER.md.');
    return false;
  }
  line('Зависимости ✓');
  return true;
}

function ensureBuild() {
  const hasDist = existsSync(DIST_ENTRY);
  if (hasDist && !rebuild) {
    line('Сборка ✓ (dist уже собран, --rebuild — пересобрать)');
    return true;
  }
  const started = Date.now();
  line(hasDist ? 'Пересборка…' : 'Сборка…');
  if (!runPnpm(['run', 'build'])) {
    fail('Сборка не удалась: текст ошибки выше, `dist` не тронут.');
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
  const url = `http://localhost:${port}/`;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { method: 'GET' });
      if (response.ok) return true;
    } catch {
      /* сервер ещё поднимается */
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  return false;
}

// ─── 7. Режимы ────────────────────────────────────────────────────────────
if (autostartAction) {
  process.exit(handleAutostart(autostartAction) ? 0 : 1);
}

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

if (!ensureDependencies()) process.exit(1);
if (!ensureBuild()) process.exit(1);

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

const server = spawn(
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
