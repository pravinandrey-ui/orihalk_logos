#!/usr/bin/env node
/**
 * Страж пакетного менеджера.
 *
 * Менеджер один — **pnpm**: `pnpm-lock.yaml` лежит в репозитории, а
 * `pnpm/action-setup` в CI ставит ту версию, что записана в
 * `package.json.packageManager`. Второй лок (npm/yarn/bun) — это два разных
 * дерева зависимостей: «у меня работает» на одном и красный первый прогон CI на
 * другом.
 *
 * Что проверяется:
 *  1. `pnpm-lock.yaml` есть в индексе git и это разбираемый лок
 *     (`lockfileVersion`) с непустым набором импортёров — лок-заготовка
 *     поставила бы пустое дерево;
 *  2. `pnpm-workspace.yaml` есть в индексе: в нём живёт `onlyBuiltDependencies`,
 *     без которого нативные сборки (`@swc/core`, `esbuild`, `sharp`,
 *     `onnxruntime-node`, `protobufjs`) молча не собираются;
 *  3. локов других менеджеров в индексе нет: `package-lock.json`, `yarn.lock`,
 *     `bun.lockb`, `bun.lock`. Если git недоступен, проверка вторых локов
 *     пропускается с предупреждением — иначе машина без git красила бы прогон.
 *
 * Запуск: `pnpm run lint:lock`. Без зависимостей; git — если он есть.
 */
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REQUIRED = 'pnpm-lock.yaml';
const WORKSPACE = 'pnpm-workspace.yaml';
const FOREIGN = ['package-lock.json', 'yarn.lock', 'bun.lockb', 'bun.lock'];

const problems = [];

/** Пути из индекса git; `null` — git недоступен (тогда судим по диску). */
function trackedFiles() {
  const result = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' });
  if (result.status !== 0 || typeof result.stdout !== 'string') return null;
  return new Set(result.stdout.split('\0').filter(Boolean));
}

const tracked = trackedFiles();
const committed = name => (tracked ? tracked.has(name) : false);
const requiredPresent = tracked ? tracked.has(REQUIRED) : existsSync(path.join(ROOT, REQUIRED));

if (!requiredPresent) {
  problems.push(`${REQUIRED}: файла нет — \`pnpm install --frozen-lockfile\` в CI упадёт на первом шаге`);
} else if (!existsSync(path.join(ROOT, REQUIRED))) {
  problems.push(`${REQUIRED}: файл в индексе, но не на диске — коммит неполный`);
} else {
  try {
    const lock = readFileSync(path.join(ROOT, REQUIRED), 'utf8');
    const lockfileVersion = lock.match(/^lockfileVersion:\s*'?([\d.]+)'?\s*$/m);
    if (!lockfileVersion) {
      problems.push(`${REQUIRED}: нет поля lockfileVersion — это не лок pnpm`);
    }
    // Импортёры — корень дерева: пустой `importers` означает лок без проекта.
    const importers = lock.match(/^importers:\s*$/m);
    if (!importers) {
      problems.push(
        `${REQUIRED}: нет секции importers — это заготовка; выполните \`pnpm install\` и закоммитьте лок`
      );
    } else {
      const afterImporters = lock.slice(lock.indexOf('importers:'));
      if (!/^\s{2}\S/m.test(afterImporters.split('\n').slice(1).join('\n'))) {
        problems.push(`${REQUIRED}: секция importers пуста — дерево зависимостей не зафиксировано`);
      }
    }
  } catch {
    problems.push(`${REQUIRED}: файл не читается — коммит неполный`);
  }
}

const workspacePresent = tracked ? tracked.has(WORKSPACE) : existsSync(path.join(ROOT, WORKSPACE));
if (!workspacePresent) {
  problems.push(
    `${WORKSPACE}: файла нет — список onlyBuiltDependencies обязан жить в репозитории, иначе нативные сборки молча не соберутся`
  );
}

for (const name of FOREIGN) {
  if (committed(name)) {
    problems.push(`${name}: второй пакетный менеджер в репозитории — оставьте один pnpm`);
  }
}
if (!tracked) {
  console.warn('[lock] git недоступен — вторые локи в индексе не проверялись');
}

if (problems.length > 0) {
  console.error('Страж лока нашёл расхождения:\n');
  for (const problem of problems) console.error(`  • ${problem}`);
  console.error(`\nВсего проблем: ${problems.length}.`);
  process.exit(1);
}

const scope = tracked ? 'репозитории' : 'рабочем каталоге (git недоступен)';
console.log(
  `Пакетный менеджер один: pnpm (\`${REQUIRED}\` + \`${WORKSPACE}\`), вторых локов в ${scope} нет.`
);
