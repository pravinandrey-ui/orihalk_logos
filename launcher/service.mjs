/**
 * Фоновый запуск лаунчера: systemd (Linux), launchd (macOS), планировщик
 * Windows. Одна точка на «службу», чтобы `orichalc.mjs` не обрастал
 * платформенными ветками.
 *
 * Это именно пользовательская служба: она работает от текущего пользователя,
 * данные книги остаются в его браузере/IndexedDB, а не в системном профиле.
 * Windows-планировщик выбран вместо `sc create`: `node.exe` не умеет
 * handshake SCM, а скрытый VBS-запуск даёт тот же результат без администратора.
 *
 * Ключевое отличие от обычного запуска: у службы НЕТ PATH пользовательской
 * оболочки (nvm/fnm/Homebrew). Поэтому node, pnpm и vite резолвятся при
 * установке в абсолютные пути, а PATH пишется в юнит/plist явно. Сам сервер
 * стартует как `node <abs>/node_modules/vite/bin/vite.js preview` — pnpm в
 * момент работы службы не нужен вообще.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SERVICE_LABEL = 'dev.pravinandrey.orichalclogos';
export const SERVICE_TASK = 'OrichalcLogos';
export const LINUX_UNIT = 'orichalc-logos.service';

/** VBS читается wscript.exe как ANSI без BOM — кириллический путь искажается. */
export const VBS_BOM = '\ufeff';

/** Байты `FF FE` в начале файла — то, что ждёт от VBS Windows Script Host. */
export function encodeWindowsVbs(text) {
  return Buffer.from(VBS_BOM + text, 'utf16le');
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    ...options,
  });
  return {
    ok: result.status === 0,
    stdout: (result.stdout || '').trim(),
    stderr: (result.stderr || '').trim(),
  };
}

function homePath(...parts) {
  return path.join(os.homedir(), ...parts);
}

/** Абсолютный путь к исполняемому файлу из PATH установочной оболочки. */
export function resolveBinary(command) {
  const result =
    process.platform === 'win32'
      ? run('where', [command])
      : run('sh', ['-c', 'command -v "$1"', 'sh', command]);
  return (
    result.stdout
      .split(/\r?\n/)
      .map(line => line.trim())
      .find(candidate => path.isAbsolute(candidate) && existsSync(candidate)) || null
  );
}

/**
 * PATH службы: каталоги уже найденных absolute-исполняемых + PATH установщика
 * + системные каталоги. Пути, которых нет на диске, отбрасываются: ссылка на
 * временный nvm-каталог в юните была бы миной при следующем обновлении Node.
 */
export function buildPathEnv(executables = [], currentPath = process.env.PATH || '') {
  const systemPaths =
    process.platform === 'win32'
      ? ['C:\\Windows\\System32', 'C:\\Windows', 'C:\\Windows\\System32\\Wbem']
      : process.platform === 'darwin'
        ? ['/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', '/usr/local/sbin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']
        : ['/usr/local/bin', '/usr/local/sbin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
  const candidates = [
    ...executables.filter(Boolean).map(executable => path.dirname(executable)),
    ...String(currentPath || '').split(path.delimiter),
    ...systemPaths,
  ];
  const seen = new Set();
  return candidates
    .filter(candidate => {
      if (!candidate || seen.has(candidate) || !path.isAbsolute(candidate) || !existsSync(candidate)) {
        return false;
      }
      seen.add(candidate);
      return true;
    })
    .join(path.delimiter);
}

/**
 * Всё, что служба должна знать о своей работе до старта: абсолютные node/pnpm/vite
 * и готовый PATH. Вызывается в момент установки/переустановки, не при каждом
 * запуске сервиса.
 */
export function resolveServicePaths(root) {
  const nodePath = process.execPath;
  const isWindows = process.platform === 'win32';
  const pnpmPath =
    resolveBinary(isWindows ? 'pnpm.cmd' : 'pnpm') ||
    resolveBinary(isWindows ? 'corepack.cmd' : 'corepack');
  const vitePath = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!existsSync(vitePath)) {
    return {
      ok: false,
      error: `Vite не найден по абсолютному пути: ${vitePath}\nСначала выполните pnpm install в корне проекта.`,
    };
  }
  return {
    ok: true,
    root,
    nodePath,
    pnpmPath,
    vitePath,
    pathEnv: buildPathEnv([nodePath, pnpmPath, vitePath]),
  };
}

function linuxUnitPath() {
  return homePath('.config', 'systemd', 'user', LINUX_UNIT);
}

/** Значение Environment= в systemd: кавычки и обратные слеши надо экранировать. */
function systemdEnvironment(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function linuxUnit({ nodePath, launcherPath, vitePath, root, logPath, pathEnv, port = 32103 }) {
  return [
    '[Unit]',
    'Description=Орихалк Логос — локальный сервер',
    'After=network.target',
    '',
    '[Service]',
    'Type=simple',
    `ExecStart="${nodePath}" "${launcherPath}" --serve --no-open --service-run --vite "${vitePath}" --port ${port}`,
    `WorkingDirectory=${root}`,
    'Restart=on-failure',
    'RestartSec=3',
    'Environment=NODE_ENV=production',
    `Environment=${systemdEnvironment(`PATH=${pathEnv}`)}`,
    `StandardOutput=append:${logPath}`,
    `StandardError=append:${logPath}`,
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n');
}

function macPlistPath() {
  return homePath('Library', 'LaunchAgents', `${SERVICE_LABEL}.plist`);
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function macPlist({ nodePath, launcherPath, vitePath, root, logPath, pathEnv, port = 32103 }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${SERVICE_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(nodePath)}</string>
    <string>${xmlEscape(launcherPath)}</string>
    <string>--serve</string>
    <string>--no-open</string>
    <string>--service-run</string>
    <string>--vite</string>
    <string>${xmlEscape(vitePath)}</string>
    <string>--port</string>
    <string>${port}</string>
  </array>
  <key>WorkingDirectory</key><string>${xmlEscape(root)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>NODE_ENV</key><string>production</string>
    <key>PATH</key><string>${xmlEscape(pathEnv)}</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${xmlEscape(logPath)}</string>
  <key>StandardErrorPath</key><string>${xmlEscape(logPath)}</string>
</dict>
</plist>
`;
}

function vbsQuote(value) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

export function windowsVbs({ nodePath, launcherPath, vitePath, root, logPath, port = 32103 }) {
  const command = `cmd /c ""${nodePath}" "${launcherPath}" --serve --no-open --service-run --vite "${vitePath}" --port ${port} >> "${logPath}" 2>&1"`;
  return [
    'Set sh = CreateObject("WScript.Shell")',
    `sh.CurrentDirectory = ${vbsQuote(root)}`,
    `sh.Run ${vbsQuote(command)}, 0, False`,
    '',
  ].join('\r\n');
}

function windowsVbsPath() {
  return path.win32.join(
    process.env.LOCALAPPDATA || homePath('AppData', 'Local'),
    'OrichalcLogos',
    'run-hidden.vbs'
  );
}

/**
 * Журнал службы на Windows лежит в `%PUBLIC%` (обычно `C:\Users\Public`), а не
 * в профиле пользователя: `cmd` из VBS не умеет надёжно перенаправлять вывод в
 * путь с кириллицей. `%PUBLIC%` — ASCII-имя даже когда `%USERNAME%` кириллица.
 */
export function windowsLogPath(publicRoot = process.env.PUBLIC || 'C:\\Users\\Public') {
  return path.win32.join(publicRoot, 'OrichalcLogos', 'launcher.log');
}

export function serviceLogPath() {
  if (process.platform === 'win32') return windowsLogPath();
  if (process.platform === 'darwin') {
    return homePath('Library', 'Logs', 'OrichalcLogos', 'launcher.log');
  }
  return homePath('.local', 'state', 'orichalc-logos', 'launcher.log');
}

function unitHasExecStart(unitPath) {
  try {
    return /^\s*ExecStart=/m.test(readFileSync(unitPath, 'utf8'));
  } catch {
    return false;
  }
}

export function installService({ nodePath, launcherPath, vitePath, root, pathEnv, port = 32103 }) {
  if (!nodePath || !launcherPath || !vitePath || !root || !pathEnv) {
    return {
      ok: false,
      message: 'Для службы нужны абсолютные пути к node, лаунчеру, vite и PATH. Выполните установку заново.',
    };
  }
  const service = { nodePath, launcherPath, vitePath, root, pathEnv, port };

  if (process.platform === 'linux') {
    const unitPath = linuxUnitPath();
    const existed = unitHasExecStart(unitPath);
    const logPath = serviceLogPath();
    mkdirSync(path.dirname(logPath), { recursive: true });
    mkdirSync(path.dirname(unitPath), { recursive: true });
    writeFileSync(unitPath, linuxUnit({ ...service, logPath }), 'utf8');
    const reload = run('systemctl', ['--user', 'daemon-reload']);
    const enable = run('systemctl', ['--user', 'enable', '--now', LINUX_UNIT]);
    if (!reload.ok || !enable.ok) {
      return { ok: false, message: (enable.stderr || reload.stderr || 'systemctl недоступен').trim() };
    }
    // `enable --now` не перезапускает уже работающий юнит: новая версия
    // лаунчера/restarter осталась бы в памяти старым процессом.
    if (existed) {
      const restarted = restartService();
      if (!restarted.ok) {
        return { ok: false, message: `Юнит обновлён, но перезапуск не удался: ${restarted.message}` };
      }
      return { ok: true, message: `Служба обновлена и перезапущена: ${unitPath}` };
    }
    return { ok: true, message: `Служба установлена: ${unitPath}` };
  }

  if (process.platform === 'darwin') {
    const plistPath = macPlistPath();
    const existed = existsSync(plistPath);
    const logPath = serviceLogPath();
    mkdirSync(path.dirname(logPath), { recursive: true });
    mkdirSync(path.dirname(plistPath), { recursive: true });
    writeFileSync(plistPath, macPlist({ ...service, logPath }), 'utf8');
    run('launchctl', ['unload', plistPath]);
    const load = run('launchctl', ['load', '-w', plistPath]);
    if (!load.ok) return { ok: false, message: (load.stderr || 'launchctl не загрузил агент').trim() };
    if (existed) {
      const restarted = restartService();
      if (!restarted.ok) {
        return { ok: false, message: `Агент обновлён, но перезапуск не удался: ${restarted.message}` };
      }
      return { ok: true, message: `Служба обновлена и перезапущена: ${plistPath}` };
    }
    return { ok: true, message: `Служба установлена: ${plistPath}` };
  }

  if (process.platform === 'win32') {
    const vbsPath = windowsVbsPath();
    const existed = run('schtasks', ['/Query', '/TN', SERVICE_TASK]).ok;
    const logPath = serviceLogPath();
    // VBS пишет журнал через `cmd >>`, а cmd не создаёт каталоги для редиректа:
    // без этого свежая Windows-установка молча не стартует.
    mkdirSync(path.dirname(logPath), { recursive: true });
    mkdirSync(path.dirname(vbsPath), { recursive: true });
    writeFileSync(vbsPath, encodeWindowsVbs(windowsVbs({ ...service, logPath })));
    const create = run('schtasks', [
      '/Create',
      '/TN',
      SERVICE_TASK,
      '/SC',
      'ONLOGON',
      '/RL',
      'LIMITED',
      '/TR',
      `wscript.exe //B "${vbsPath}"`,
      '/F',
    ]);
    if (!create.ok) return { ok: false, message: (create.stderr || 'schtasks не создал задачу').trim() };
    if (existed) {
      const restarted = restartService();
      if (!restarted.ok) {
        return { ok: false, message: `Задача обновлена, но перезапуск не удался: ${restarted.message}` };
      }
      return { ok: true, message: 'Служба обновлена и перезапущена (планировщик Windows, без консоли).' };
    }
    const start = run('schtasks', ['/Run', '/TN', SERVICE_TASK]);
    return {
      ok: true,
      message: start.ok
        ? 'Служба установлена и запущена (планировщик Windows, без консоли).'
        : 'Служба установлена; запустить её можно при следующем входе.',
    };
  }

  return { ok: false, message: `Платформа ${process.platform} не поддерживается.` };
}

export function removeService() {
  if (process.platform === 'linux') {
    run('systemctl', ['--user', 'disable', '--now', LINUX_UNIT]);
    const unitPath = linuxUnitPath();
    if (existsSync(unitPath)) rmSync(unitPath, { force: true });
    run('systemctl', ['--user', 'daemon-reload']);
    return { ok: true, message: 'Служба удалена.' };
  }

  if (process.platform === 'darwin') {
    const plistPath = macPlistPath();
    run('launchctl', ['unload', '-w', plistPath]);
    if (existsSync(plistPath)) rmSync(plistPath, { force: true });
    return { ok: true, message: 'Служба удалена.' };
  }

  if (process.platform === 'win32') {
    run('schtasks', ['/End', '/TN', SERVICE_TASK]);
    run('schtasks', ['/Delete', '/TN', SERVICE_TASK, '/F']);
    const vbsPath = windowsVbsPath();
    if (existsSync(vbsPath)) rmSync(vbsPath, { force: true });
    return { ok: true, message: 'Служба удалена.' };
  }

  return { ok: false, message: `Платформа ${process.platform} не поддерживается.` };
}

export function serviceStatus() {
  if (process.platform === 'linux') {
    const unitPath = linuxUnitPath();
    const unitExists = existsSync(unitPath);
    const hasExecStart = unitHasExecStart(unitPath);
    const active = run('systemctl', ['--user', 'is-active', LINUX_UNIT]);
    const enabled = run('systemctl', ['--user', 'is-enabled', LINUX_UNIT]);
    return {
      installed: unitExists && hasExecStart,
      running: hasExecStart && active.stdout === 'active',
      message: !unitExists
        ? 'юнит не установлен'
        : !hasExecStart
          ? `юнит есть, но без ExecStart: ${unitPath}`
          : `автозапуск: ${enabled.stdout || 'нет'}, состояние: ${active.stdout || 'нет'}`,
    };
  }

  if (process.platform === 'darwin') {
    const plistPath = macPlistPath();
    let hasProgramArguments = false;
    try {
      hasProgramArguments = /<key>ProgramArguments<\/key>/.test(readFileSync(plistPath, 'utf8'));
    } catch {
      hasProgramArguments = false;
    }
    const listed = run('launchctl', ['list', SERVICE_LABEL]);
    return {
      installed: existsSync(plistPath) && hasProgramArguments,
      running: hasProgramArguments && listed.ok,
      message: !existsSync(plistPath)
        ? 'агент не установлен'
        : !hasProgramArguments
          ? `plist без ProgramArguments: ${plistPath}`
          : listed.ok
            ? 'агент загружен'
            : 'агент не загружен',
    };
  }

  if (process.platform === 'win32') {
    const query = run('schtasks', ['/Query', '/TN', SERVICE_TASK]);
    const vbsPath = windowsVbsPath();
    const vbsExists = existsSync(vbsPath);
    return {
      installed: query.ok && vbsExists,
      running: query.ok && vbsExists,
      message: query.ok && !vbsExists
        ? `задача есть, но VBS отсутствует: ${vbsPath}`
        : query.ok
          ? 'задача зарегистрирована'
          : 'задача не найдена',
    };
  }

  return { installed: false, running: false, message: `Платформа ${process.platform} не поддерживается.` };
}

export function restartService() {
  if (process.platform === 'linux') {
    const result = run('systemctl', ['--user', 'restart', LINUX_UNIT]);
    return { ok: result.ok, message: result.ok ? 'Служба перезапущена.' : result.stderr };
  }
  if (process.platform === 'darwin') {
    const plistPath = macPlistPath();
    const uid = process.getuid?.() ?? 0;
    const result = run('launchctl', ['kickstart', '-k', `gui/${uid}/${SERVICE_LABEL}`]);
    return {
      ok: result.ok,
      message: result.ok ? 'Служба перезапущена.' : result.stderr || `Проверьте ${plistPath}`,
    };
  }
  if (process.platform === 'win32') {
    run('schtasks', ['/End', '/TN', SERVICE_TASK]);
    const result = run('schtasks', ['/Run', '/TN', SERVICE_TASK]);
    return { ok: result.ok, message: result.ok ? 'Служба перезапущена.' : result.stderr };
  }
  return { ok: false, message: `Платформа ${process.platform} не поддерживается.` };
}
