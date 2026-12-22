#!/usr/bin/env node
/**
 * Общий интерактивный установщик «Орихалк Логоса».
 *
 * Смотрит окружение (ОС и версию, архитектуру, графический сеанс, пакетный
 * менеджер, менеджер пользовательской службы) и рекомендует один из путей:
 *
 *  - нативное приложение Electron (установщик текущей ОС);
 *  - локальный веб как пользовательская служба с автозапуском (systemd --user,
 *    launchd или планировщик заданий Windows);
 *  - локальный веб вручную — без автозапуска, только для разовой проверки.
 *
 * Скрипт не скачивает ничего из сети и не требует root: если системная
 * установка Linux недоступна, .deb распаковывается для текущего пользователя в
 * ~/.local/opt/orichalc-logos и появляется в меню «Показать приложения».
 *
 * Запуск:
 *   node scripts/install.mjs                 — интерактивно
 *   node scripts/install.mjs --option electron|web-service|web-foreground
 *   node scripts/install.mjs --yes           — без вопросов, рекомендуемый путь
 *   node scripts/install.mjs --user          — Linux: установить для пользователя
 *   node scripts/install.mjs --dry-run       — только показать план
 */
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
export const DESKTOP_ID = 'orichalc-logos';
export const APP_NAME = 'Орихалк Логос';

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Разбирает `/etc/os-release` без запуска shell. */
export function parseOsRelease(text) {
  const data = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match) continue;
    const raw = match[2].trim();
    data[match[1]] = raw.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
  }
  return {
    id: (data.ID || '').toLowerCase(),
    versionId: data.VERSION_ID || '',
    prettyName: data.PRETTY_NAME || data.NAME || '',
    like: (data.ID_LIKE || '').toLowerCase().split(/\s+/).filter(Boolean),
  };
}

/** Менеджер пакетов для подсказки/сборки, если он есть в системе. */
export function detectPackageManager(platform, available, distroId = '') {
  const has = name => available.includes(name);
  if (platform === 'win32') {
    if (has('winget')) return { id: 'winget', label: 'winget', install: 'winget install' };
    if (has('choco')) return { id: 'choco', label: 'Chocolatey', install: 'choco install' };
    return null;
  }
  if (platform === 'darwin') {
    return has('brew') ? { id: 'brew', label: 'Homebrew', install: 'brew install' } : null;
  }
  if (['ubuntu', 'debian', 'linuxmint', 'pop'].includes(distroId) || has('apt-get')) {
    if (has('apt-get')) return { id: 'apt', label: 'APT (Debian/Ubuntu)', install: 'sudo apt install' };
    if (has('dpkg')) return { id: 'dpkg', label: 'dpkg', install: 'sudo dpkg -i' };
  }
  if (['fedora', 'rhel', 'centos', 'rocky', 'almalinux'].includes(distroId) || has('dnf')) {
    if (has('dnf')) return { id: 'dnf', label: 'DNF (Fedora/RHEL)', install: 'sudo dnf install' };
  }
  if (has('yum')) return { id: 'yum', label: 'YUM', install: 'sudo yum install' };
  if (has('pacman')) return { id: 'pacman', label: 'pacman (Arch)', install: 'sudo pacman -S' };
  if (has('zypper')) return { id: 'zypper', label: 'zypper (openSUSE)', install: 'sudo zypper install' };
  return null;
}

function commandAvailable(command) {
  const result =
    process.platform === 'win32'
      ? spawnSync('where', [command], { stdio: 'ignore' })
      : spawnSync('sh', ['-c', 'command -v "$1" >/dev/null 2>&1', 'sh', command], {
          stdio: 'ignore',
        });
  return result.status === 0;
}

function firstArtifact(patterns) {
  const dir = path.join(ROOT, 'release-desktop');
  if (!existsSync(dir)) return null;
  let entries = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return null;
  }
  for (const pattern of patterns) {
    const found = entries
      .filter(name => pattern.test(name) && !name.endsWith('.blockmap'))
      .sort()
      .at(-1);
    if (found) return path.join(dir, found);
  }
  return null;
}

function desktopArtifact(platform) {
  if (platform === 'linux') {
    return firstArtifact([/^orichalc-logos-.*-linux-amd64\.deb$/, /\.deb$/]) ||
      firstArtifact([/^orichalc-logos-.*-linux-x86_64\.AppImage$/, /\.AppImage$/]);
  }
  if (platform === 'win32') return firstArtifact([/^orichalc-logos-.*-win.*\.exe$/, /\.exe$/]);
  if (platform === 'darwin') return firstArtifact([/^orichalc-logos-.*-mac.*\.dmg$/, /\.dmg$/]);
  return null;
}

function linuxServiceMechanism(env = process.env) {
  if (commandAvailable('systemctl') && (env.XDG_RUNTIME_DIR || env.DBUS_SESSION_BUS_ADDRESS)) {
    const result = spawnSync('systemctl', ['--user', 'show-environment'], { stdio: 'ignore' });
    if (result.status === 0) return 'systemd --user';
  }
  return 'ярлык автозапуска ~/.config/autostart (если systemd недоступен)';
}

function detectInstalled(platform, home = os.homedir()) {
  const paths =
    platform === 'win32'
      ? [
          path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Programs', 'Орихалк Логос'),
        ]
      : platform === 'darwin'
        ? ['/Applications/Орихалк Логос.app']
        : [
            '/opt/Орихалк Логос',
            path.join(home, '.local', 'opt', 'orichalc-logos'),
          ];
  return paths.find(candidate => existsSync(candidate)) || null;
}

/** Собирает факты об окружении. `--dry-run` печатает их без установки. */
const PNPM_BIN = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

function canSudoNow() {
  if (process.getuid?.() === 0) return true;
  return spawnSync('sudo', ['-n', 'true'], { stdio: 'ignore' }).status === 0;
}

export function detectEnvironment(options = {}) {
  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  const home = options.home || os.homedir();
  const env = options.env || process.env;
  const pkg = readJson(path.join(ROOT, 'package.json')) || { version: '0.0.0' };
  let distro = { id: '', versionId: '', prettyName: '', like: [] };
  if (platform === 'linux') {
    try {
      distro = parseOsRelease(readFileSync('/etc/os-release', 'utf8'));
    } catch {
      /* не Debian/Ubuntu — просто пустое имя */
    }
  }
  const available = options.available || [
    'apt-get',
    'dpkg',
    'dnf',
    'yum',
    'pacman',
    'zypper',
    'brew',
    'winget',
    'choco',
    'systemctl',
    'sudo',
    'pnpm',
  ].filter(commandAvailable);
  const hasGraphicalSession =
    options.hasGraphicalSession ??
    (platform === 'linux'
      ? Boolean(env.DISPLAY || env.WAYLAND_DISPLAY)
      : platform === 'win32' || platform === 'darwin');
  const pnpm = available.includes('pnpm');
  const artifact = options.artifact ?? desktopArtifact(platform);
  return {
    platform,
    arch,
    version: pkg.version,
    osName:
      platform === 'win32'
        ? `Windows ${os.release()}`
        : platform === 'darwin'
          ? `macOS ${os.release()}`
          : distro.prettyName || 'Linux',
    distroId: distro.id,
    packageManager: detectPackageManager(platform, available, distro.id),
    available,
    canSudo: platform === 'linux' ? (options.canSudo ?? canSudoNow()) : false,
    hasGraphicalSession,
    serviceMechanism:
      platform === 'linux'
        ? linuxServiceMechanism(env)
        : platform === 'darwin'
          ? 'launchd LaunchAgent'
          : 'планировщик заданий Windows',
    artifact,
    pnpm,
    node: process.version,
    installedAt: detectInstalled(platform, home),
    root: ROOT,
  };
}

/** Рекомендация по окружению: нативный Electron или локальный веб-служба. */
export function recommendInstallOption(info) {
  if (!info.hasGraphicalSession) {
    return {
      id: 'web-service',
      reason:
        'Графический сеанс не обнаружен: Electron-окно здесь не открыть. Локальный веб как служба с автозапуском продолжит работать в фоне.',
    };
  }
  return {
    id: 'electron',
    reason:
      'Обнаружен графический сеанс: нативное приложение открывается своим окном и ставится в меню приложений. Локальный веб тоже доступен — как служба с автозапуском или вручную.',
  };
}

export function installerOptions(info) {
  const recommended = recommendInstallOption(info);
  const webServiceRecommended = recommended.id === 'web-service';
  return [
    {
      id: 'electron',
      label: 'Нативное приложение Electron',
      hint: info.artifact
        ? `найти установщик: ${path.basename(info.artifact)}`
        : `установщик ещё не собран — понадобится сборка для ${info.platform}/${info.arch}`,
      recommended: recommended.id === 'electron',
    },
    {
      id: 'web-service',
      label: 'Локальный веб как служба с автозапуском',
      hint: `сервер сам поднимется после входа (${info.serviceMechanism}); окно откроется в браузере`,
      recommended: webServiceRecommended,
    },
    {
      id: 'web-foreground',
      label: 'Локальный веб вручную, без автозапуска',
      hint: 'без автозапуска — только для разовой проверки: сервер живёт, пока открыта консоль',
      recommended: false,
    },
  ];
}

export function formatEnvironmentSummary(info) {
  const lines = [
    `${APP_NAME} ${info.version}`,
    `Система: ${info.osName} · ${info.arch}`,
    `Графический сеанс: ${info.hasGraphicalSession ? 'есть' : 'не обнаружен'}`,
    `Пакетный менеджер: ${info.packageManager ? info.packageManager.label : 'не найден'}`,
    `Служба автозапуска: ${info.serviceMechanism}`,
    `Node: ${info.node}${info.pnpm ? ' · pnpm есть' : ' · pnpm не найден'}`,
    `Установщик Electron: ${info.artifact ? path.relative(ROOT, info.artifact) : 'не найден в release-desktop/'}`,
    `Уже установлено: ${info.installedAt || 'нет'}`,
  ];
  return lines.join('\n');
}

/**
 * Shell-обёртка для пользовательской установки Electron на Linux.
 *
 * В `~/.local/opt` распакованный `chrome-sandbox` принадлежит пользователю, а
 * Electron требует setuid-root helper (владелец 0, режим 4755) и без него
 * падает с FATAL `setuid_sandbox_host.cc`. В такой установке добавляем
 * `--no-sandbox`; если же системный пакет или ручная настройка сделали helper
 * правильным, запускаем как обычно — без отключения sandbox.
 */
export function buildLinuxWrapper(binaryPath, options = {}) {
  const escaped = String(binaryPath).replace(/"/g, '\\"');
  const body = options.forceNoSandbox
    ? `exec "${escaped}" --no-sandbox "$@"`
    : [
        `BIN="${escaped}"`,
        'SANDBOX="$(dirname "$BIN")/chrome-sandbox"',
        'if [ -f "$SANDBOX" ]; then',
        "  SANDBOX_STATE=\"$(stat -c '%u %a' \"$SANDBOX\" 2>/dev/null || true)\"",
        '  if [ "$SANDBOX_STATE" != "0 4755" ]; then',
        '    exec "$BIN" --no-sandbox "$@"',
        '  fi',
        'fi',
        'exec "$BIN" "$@"',
      ].join('\n');
  return `#!/usr/bin/env sh\n${body}\n`;
}

export function buildDesktopEntry({ execPath, icon = DESKTOP_ID, name = APP_NAME }) {
  const raw = String(execPath);
  // Кавычки — только когда путь этого требует: простой путь без пробелов
  // читается одинаково всеми меню приложений (GNOME, KDE, Xfce).
  const executable = /[\s"\\]/.test(raw)
    ? `"${raw.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
    : raw;
  return [
    '[Desktop Entry]',
    `Name=${name}`,
    `Exec=${executable} %U`,
    'Terminal=false',
    'Type=Application',
    `Icon=${icon}`,
    `StartupWMClass=${DESKTOP_ID}`,
    'Comment=Рабочее пространство автора: книга, Библия мира и помощники на устройстве',
    'Categories=Office;',
    '',
  ].join('\n');
}

function run(command, args, options = {}) {
  return spawnSync(command, args, { encoding: 'utf8', ...options });
}

function runInherit(command, args, options = {}) {
  return spawnSync(command, args, { stdio: 'inherit', ...options });
}

function findAppDir(extractRoot) {
  const optDir = path.join(extractRoot, 'opt');
  if (!existsSync(optDir)) return null;
  const entries = readdirSync(optDir);
  const dir = entries.map(name => path.join(optDir, name)).find(candidate => statSync(candidate).isDirectory());
  return dir || null;
}

function findIconFiles(root) {
  const out = [];
  const iconsRoot = path.join(root, 'usr', 'share', 'icons', 'hicolor');
  if (!existsSync(iconsRoot)) return out;
  for (const size of readdirSync(iconsRoot)) {
    const apps = path.join(iconsRoot, size, 'apps');
    if (!existsSync(apps)) continue;
    for (const file of readdirSync(apps)) {
      if (file.endsWith('.png')) out.push({ size, file: path.join(apps, file) });
    }
  }
  return out;
}

/**
 * Установка Linux-пакета для текущего пользователя (без root): содержимое .deb
 * распаковывается в ~/.local/opt/orichalc-logos, иконки — в hicolor, ярлык — в
 * ~/.local/share/applications. Именно этот путь даёт пункт в «Показать приложения».
 */
export function installLinuxDebForUser(debPath, home = os.homedir(), options = {}) {
  const temp = options.tempRoot || mkdtempSync(path.join(os.tmpdir(), 'orichalc-deb-'));
  try {
    const extracted = run('dpkg-deb', ['-x', debPath, temp]);
    if (extracted.status !== 0) {
      throw new Error(
        `Не удалось распаковать ${debPath}: ${extracted.stderr || 'dpkg-deb недоступен'}. Нужен dpkg-deb (Debian/Ubuntu) или установите AppImage.`
      );
    }
    const sourceAppDir = findAppDir(temp);
    if (!sourceAppDir) throw new Error(`В пакете ${debPath} не найдена папка приложения.`);
    const targetDir = path.join(home, '.local', 'opt', DESKTOP_ID);
    rmSync(targetDir, { recursive: true, force: true });
    mkdirSync(path.dirname(targetDir), { recursive: true });
    cpSync(sourceAppDir, targetDir, { recursive: true });

    const binaryName = options.binaryName || DESKTOP_ID;
    const binaryPath = path.join(targetDir, binaryName);
    const realBinaryPath = path.join(targetDir, `${binaryName}.bin`);
    if (existsSync(binaryPath)) {
      // Сам Electron-бинарник убираем за обёртку: тогда запуск по прежнему
      // пути из закэшированного меню приложений тоже получает --no-sandbox,
      // когда chrome-sandbox не setuid-root.
      renameSync(binaryPath, realBinaryPath);
      chmodSync(realBinaryPath, 0o755);
      writeFileSync(binaryPath, buildLinuxWrapper(realBinaryPath), {
        encoding: 'utf8',
        mode: 0o755,
      });
    }

    const icons = findIconFiles(temp);
    const iconRoot = path.join(home, '.local', 'share', 'icons', 'hicolor');
    for (const icon of icons) {
      const dir = path.join(iconRoot, icon.size, 'apps');
      mkdirSync(dir, { recursive: true });
      cpSync(icon.file, path.join(dir, `${DESKTOP_ID}.png`));
    }
    const appsDir = path.join(home, '.local', 'share', 'applications');
    mkdirSync(appsDir, { recursive: true });
    const desktopPath = path.join(appsDir, `${DESKTOP_ID}.desktop`);
    const binDir = path.join(home, '.local', 'bin');
    mkdirSync(binDir, { recursive: true });
    const wrapperPath = path.join(binDir, DESKTOP_ID);
    const launchTarget = existsSync(realBinaryPath) ? realBinaryPath : binaryPath;
    writeFileSync(wrapperPath, buildLinuxWrapper(launchTarget), { encoding: 'utf8', mode: 0o755 });
    writeFileSync(desktopPath, buildDesktopEntry({ execPath: binaryPath }), 'utf8');

    // Необязательные обновления кэшей меню и иконок: отсутствие утилит не ошибка.
    run('update-desktop-database', [appsDir]);
    run('gtk-update-icon-cache', ['-f', '-t', iconRoot]);
    const validation = run('desktop-file-validate', [desktopPath]);
    return {
      targetDir,
      binaryPath,
      desktopPath,
      wrapperPath,
      iconCount: icons.length,
      valid: validation.status === 0,
      validation: validation.stderr || validation.stdout || '',
    };
  } finally {
    if (!options.tempRoot) rmSync(temp, { recursive: true, force: true });
  }
}

export function installLinuxAppImageForUser(appImagePath, home = os.homedir()) {
  const targetDir = path.join(home, '.local', 'opt', DESKTOP_ID);
  rmSync(targetDir, { recursive: true, force: true });
  mkdirSync(targetDir, { recursive: true });
  const target = path.join(targetDir, `${DESKTOP_ID}.AppImage`);
  cpSync(appImagePath, target);
  chmodSync(target, 0o755);
  const binDir = path.join(home, '.local', 'bin');
  mkdirSync(binDir, { recursive: true });
  const wrapperPath = path.join(binDir, DESKTOP_ID);
  writeFileSync(
    wrapperPath,
    buildLinuxWrapper(target, { forceNoSandbox: true }),
    { encoding: 'utf8', mode: 0o755 }
  );
  const appsDir = path.join(home, '.local', 'share', 'applications');
  mkdirSync(appsDir, { recursive: true });
  const desktopPath = path.join(appsDir, `${DESKTOP_ID}.desktop`);
  writeFileSync(desktopPath, buildDesktopEntry({ execPath: wrapperPath }), 'utf8');
  const iconSource = path.join(ROOT, 'public', 'icon-512.png');
  if (existsSync(iconSource)) {
    const iconDir = path.join(home, '.local', 'share', 'icons', 'hicolor', '512x512', 'apps');
    mkdirSync(iconDir, { recursive: true });
    cpSync(iconSource, path.join(iconDir, `${DESKTOP_ID}.png`));
  }
  run('update-desktop-database', [appsDir]);
  return { targetDir, binaryPath: target, desktopPath, wrapperPath, valid: true, validation: '' };
}

function packageVersion() {
  return (readJson(path.join(ROOT, 'package.json')) || { version: '0.0.0' }).version;
}

function buildNativeArtifact() {
  const target =
    process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : 'linux';
  const result = runInherit(PNPM_BIN, ['run', `desktop:dist:${target}`], { cwd: ROOT });
  if (result.status !== 0) {
    throw new Error(
      `Сборка установщика не удалась. Нужны Node 22.12+, pnpm 10 и зависимости: pnpm install --frozen-lockfile.`
    );
  }
}

async function installElectron(info, flags) {
  let artifact = info.artifact;
  if (!artifact && flags.build) {
    console.log('· Собираю установщик текущей ОС…');
    buildNativeArtifact();
    artifact = desktopArtifact(info.platform);
  }
  if (!artifact) {
    const version = packageVersion();
    const target =
      info.platform === 'win32' ? 'win' : info.platform === 'darwin' ? 'mac' : 'linux';
    console.log(
      `Установщик для ${info.platform}/${info.arch} не найден в release-desktop/.\n` +
        `Соберите его из исходников: pnpm run desktop:dist:${target}\n` +
        `Готовый файл появится в release-desktop/ (версия ${version}); затем запустите установщик ещё раз.` +
        (info.platform === 'linux'
          ? '\nНа Linux без root можно поставить .deb для пользователя: node scripts/install.mjs --option electron --user'
          : '')
    );
    return false;
  }
  if (flags.dryRun) {
    console.log(`Будет установлено: ${path.relative(ROOT, artifact)}`);
    return true;
  }
  if (info.platform === 'linux') {
    if (artifact.endsWith('.deb')) {
      const root = process.getuid?.() === 0;
      const sudoAvailable =
        !flags.user && (root || run('sudo', ['-n', 'true']).status === 0);
      if (sudoAvailable) {
        console.log('· Устанавливаю системный .deb через APT…');
        const command = root ? 'apt-get' : 'sudo';
        const args = root
          ? ['install', '-y', path.resolve(artifact)]
          : ['apt-get', 'install', '-y', path.resolve(artifact)];
        const result = runInherit(command, args);
        if (result.status === 0) return true;
        console.log('Системная установка не удалась — ставлю для пользователя.');
      } else {
        console.log('· Системная установка недоступна без root — ставлю для пользователя.');
      }
      const installed = installLinuxDebForUser(artifact);
      console.log(`Готово: ${installed.binaryPath}`);
      console.log(`Пункт меню: ${installed.desktopPath}`);
      console.log(`Иконок установлено: ${installed.iconCount}`);
      if (!installed.valid) {
        console.log(`desktop-file-validate: ${installed.validation.trim() || 'предупреждение'}`);
      }
      console.log('Приложение появится в меню «Показать приложения» (возможно, после выхода и входа).');
      return true;
    }
    if (artifact.endsWith('.AppImage')) {
      const installed = installLinuxAppImageForUser(artifact);
      console.log(`Готово: ${installed.binaryPath}`);
      console.log(`Пункт меню: ${installed.desktopPath}`);
      return true;
    }
  }
  if (info.platform === 'win32') {
    console.log(`· Открываю установщик ${path.relative(ROOT, artifact)}…`);
    const result = spawnSync('cmd', ['/c', 'start', '""', artifact], { stdio: 'ignore' });
    if (result.status !== 0) {
      console.log(`Запустите установщик вручную: ${artifact}`);
      return false;
    }
    return true;
  }
  if (info.platform === 'darwin') {
    console.log(`· Открываю образ ${path.relative(ROOT, artifact)}…`);
    const result = run('open', [artifact]);
    if (result.status !== 0) {
      console.log(`Откройте образ вручную и перетащите приложение в Applications: ${artifact}`);
      return false;
    }
    return true;
  }
  console.log(`Установите файл вручную: ${artifact}`);
  return false;
}

function installWebService(info, flags) {
  if (flags.dryRun) {
    console.log('Будет установлена пользовательская служба и собран локальный веб (launcher/orichalc.mjs --install --no-open).');
    return true;
  }
  if (!existsSync(path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'))) {
    if (!info.pnpm) {
      console.log('Нужен pnpm 10: установите Node 22.12+ и выполните corepack enable.');
      return false;
    }
    console.log('· Устанавливаю зависимости (pnpm install --frozen-lockfile)…');
    const deps = runInherit(PNPM_BIN, ['install', '--frozen-lockfile'], { cwd: ROOT });
    if (deps.status !== 0) return false;
  }
  console.log(`· Ставлю локальный веб как службу (${info.serviceMechanism})…`);
  const result = runInherit(
    process.execPath,
    [path.join(ROOT, 'launcher', 'orichalc.mjs'), '--install', '--no-open'],
    { cwd: ROOT }
  );
  if (result.status !== 0) {
    console.log('Служба не установлена — смотрите сообщение выше.');
    return false;
  }
  console.log('Готово: сервер будет подниматься как пользовательская служба при входе.');
  console.log('Открыть локальный веб: http://localhost:32103 (PWA ставится из меню браузера).');
  console.log('Управление: node launcher/orichalc.mjs --service status|restart|remove');
  return true;
}

function explainWebForeground() {
  console.log('Запуск локального веба вручную:');
  console.log('  pnpm install --frozen-lockfile');
  console.log('  node launcher/orichalc.mjs --serve --open');
  console.log('Адрес: http://localhost:32103');
  console.log('Для постоянной работы без открытой консоли выберите службу с автозапуском.');
}

async function main() {
  const argv = process.argv.slice(2);
  const has = name => argv.includes(name);
  const flag = name => {
    const index = argv.indexOf(name);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  if (has('--help') || has('-h')) {
    console.log(
      [
        'Орихалк Логос — общий установщик',
        '',
        'Запуск: node scripts/install.mjs [флаги]',
        '',
        'Флаги:',
        '  --option electron|web-service|web-foreground  выбрать путь без меню',
        '  --yes, --non-interactive                      согласиться с рекомендацией',
        '  --user                                         Linux: установить .deb для пользователя (без root)',
        '  --build                                        собрать установщик текущей ОС, если его нет',
        '  --dry-run                                      показать план и ничего не менять',
        '  --help                                         эта справка',
        '',
        'Для локального веба рекомендуется служба с автозапуском (--option web-service):',
        'systemd --user, launchd или планировщик заданий Windows.',
      ].join('\n')
    );
    process.exit(0);
  }
  const flags = {
    dryRun: has('--dry-run'),
    yes: has('--yes') || has('--non-interactive'),
    user: has('--user'),
    build: has('--build'),
    option: flag('--option'),
  };
  const info = detectEnvironment();
  console.log(formatEnvironmentSummary(info));
  const recommendation = recommendInstallOption(info);
  console.log(`\nРекомендация: ${recommendation.id === 'electron' ? 'нативное приложение Electron' : 'локальный веб как служба с автозапуском'}`);
  console.log(recommendation.reason);

  if (flags.option && !['electron', 'web-service', 'web-foreground'].includes(flags.option)) {
    console.error('Неизвестный вариант --option. Допустимо: electron, web-service, web-foreground.');
    process.exit(2);
  }
  let selected = flags.option;
  if (!selected && flags.yes) selected = recommendation.id;
  if (!selected) {
    if (!process.stdin.isTTY) {
      console.log('\nНеинтерактивный ввод не обнаружен. Используйте --option electron|web-service|web-foreground или --yes.');
      process.exit(2);
    }
    const options = installerOptions(info);
    console.log('\nКак установить?');
    options.forEach((item, index) => {
      console.log(
        `  ${index + 1}. ${item.label}${item.recommended ? ' — рекомендуется' : ''}\n     ${item.hint}`
      );
    });
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = (await rl.question('\nВыберите номер [Enter — рекомендуется]: ')).trim();
    rl.close();
    const picked = answer ? options[Number(answer) - 1] : options.find(item => item.recommended);
    if (!picked) {
      console.log('Ничего не выбрано — выходим.');
      process.exit(0);
    }
    selected = picked.id;
  }

  let ok = false;
  if (selected === 'electron') ok = await installElectron(info, flags);
  else if (selected === 'web-service') ok = installWebService(info, flags);
  else {
    explainWebForeground();
    ok = true;
  }
  process.exit(ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
