#!/usr/bin/env node
/**
 * Страж тестов: не даёт вернуться практикам, которые уже ломали прогон.
 *
 * Проверяет `e2e-tests/**\/*.spec.ts` и unit-тесты (`src/**\/__tests__/**`,
 * `server/*.test.ts`, `launcher/**\/*.test.ts`) и падает, если найдено:
 *
 * - `waitForTimeout` — флейк и маскировка незавершённой загрузки;
 * - `localStorage.clear()`, `.clear()` у objectStore, `deleteDatabase` — стирают
 *   данные пользователя, потому что прогон идёт на origin preview;
 * - `test.only` / `describe.only` / `it.only` — остальные кейсы молча не бегут;
 * - заведомо ложное ожидание (`toBe('НЕТ_ОШИБОК')`) — всегда красная панель;
 * - `seedBook(...)` без импорта из `./fixtures/book` — не зарегистрирована уборка;
 * - своя `function makeStorage(` — третья копия фейкового хранилища;
 * - `const x: Book = {` (и `PipelineStage`/`AgentConfig`) — доменный объект,
 *   собранный руками вместо фабрики `src/test/factories`;
 * - `test`/`expect` из `@playwright/test` — спек обходит общую фикстуру
 *   (`e2e-tests/fixtures/app.ts`: бюджет времени и заглушка сети). Типовые
 *   импорты (`import { type Page } from '@playwright/test'`) разрешены.
 *
 * Комментарии игнорируются: упоминать запрет в документации можно.
 *
 * Использование:
 *   npm run lint:tests
 *   node scripts/check-tests.mjs --list
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const E2E = resolve(ROOT, 'e2e-tests');
const SRC = resolve(ROOT, 'src');
const SERVER = resolve(ROOT, 'server');
const LAUNCHER = resolve(ROOT, 'launcher');

const RULES = [
  {
    id: 'timeout',
    pattern: /\bwaitForTimeout\s*\(/,
    hint: 'ждите состояние (`toBeVisible`, `toHaveCount(0)`), а не время',
  },
  {
    id: 'storage-wipe',
    pattern: /(?:localStorage|sessionStorage)\.clear\s*\(|\.objectStore\([^)]*\)[\s\S]{0,40}?\.clear\s*\(|\bdeleteDatabase\s*\(/,
    hint: 'прогон идёт на origin preview — убирайте только свои ключи (registerStorageCleanup)',
  },
  {
    id: 'focused-test',
    pattern: /\b(?:test|describe|it)\.only\s*\(/,
    hint: 'сфокусированный тест выключает остальные — уберите .only перед коммитом',
  },
  {
    id: 'always-failing',
    pattern: /toBe\(\s*['"`]НЕТ_ОШИБОК['"`]\s*\)/,
    hint: 'заведомо ложное ожидание держит панель тестов красной',
  },
  {
    id: 'dup-storage-helper',
    pattern: /function\s+makeStorage\s*\(/,
    hint: 'фейковое хранилище — `stubWebStorage` из `src/test/helpers/storage.ts`, копия запрещена',
  },
  {
    id: 'hand-built-fixture',
    pattern: /:\s*(?:Book|PipelineStage|AgentConfig)\s*=\s*\{/,
    hint: 'доменные объекты — через фабрики `src/test/factories` (makeBook/makeStage/makeAgentConfig)',
  },
];

/** Правила, которые касаются и unit-тестов: копипаст формы и уборка живут везде. */
const UNIT_RULE_IDS = new Set(['focused-test', 'dup-storage-helper', 'hand-built-fixture']);

/** Убирает строчные комментарии, чтобы правила не срабатывали на пояснениях. */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '))
    .replace(/(^|\s)\/\/[^\n]*/g, '$1');
}

function walk(dir, extensions, out = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry === 'node_modules' || entry === 'dist') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full, extensions, out);
      continue;
    }
    if (extensions.some(ext => entry.endsWith(ext))) out.push(full);
  }
  return out;
}

function collectE2ESpecs() {
  return walk(E2E, ['.spec.ts']);
}

function collectUnitTests() {
  return [
    ...walk(SRC, ['.test.ts', '.test.tsx']),
    ...walk(SERVER, ['.test.ts']),
    ...walk(LAUNCHER, ['.test.ts']),
  ];
}

const problems = [];

function check(file, rules) {
  const raw = readFileSync(file, 'utf8');
  const source = stripComments(raw);
  const rel = relative(ROOT, file);

  for (const rule of rules) {
    const match = rule.pattern.exec(source);
    if (!match) continue;
    const line = source.slice(0, match.index).split('\n').length;
    problems.push(`${rel}:${line} — ${rule.id}: ${rule.hint}`);
  }

  // Уборка за собой: спек, который сеет данные, обязан импортировать фикстуру.
  if (file.endsWith('.spec.ts') && /\bseedBook\s*\(|\bwriteIndexedDbEntries\s*\(/.test(source)) {
    if (!/from\s+['"]\.\/fixtures\/book['"]/.test(source) && !/from\s+['"]\.\/fixtures\//.test(source)) {
      problems.push(
        `${rel} — cleanup: спек сеет данные, но не импортирует e2e-tests/fixtures/book`
      );
    }
  }

  // Единая точка входа: `test` и `expect` берутся из `./fixtures/app`.
  //
  // Личный `test.describe.configure({ timeout })` — ровно тот приём, из-за
  // которого долг появился: в прошлый раз поправили три файла из ста одного.
  // Пока импорт разрешён напрямую, следующий спек снова заведёт себе таймаут и
  // снова обойдёт заглушку `api.github.com`, поэтому правило машинное.
  if (file.endsWith('.spec.ts')) {
    const direct = /import\s*\{([^}]*)\}\s*from\s*['"]@playwright\/test['"]/.exec(source);
    if (direct) {
      const values = direct[1]
        .split(',')
        .map(name => name.trim())
        .filter(Boolean)
        .filter(name => !name.startsWith('type '));
      if (values.length > 0) {
        problems.push(
          `${rel} — shared-test: импортируйте \`test\` и \`expect\` из './fixtures/app' ` +
            `(общий бюджет времени и заглушка сети), а из '@playwright/test' — только типы`
        );
      }
    }
  }
}

if (process.argv.includes('--list')) {
  for (const rule of RULES) console.log(`${rule.id}: ${rule.hint}`);
  process.exit(0);
}

for (const file of collectE2ESpecs()) check(file, RULES);
for (const file of collectUnitTests()) {
  check(
    file,
    RULES.filter(rule => UNIT_RULE_IDS.has(rule.id))
  );
}

if (problems.length > 0) {
  console.error('Стражи тестов не пройдены:\n');
  for (const problem of problems) console.error(`  ${problem}`);
  console.error(`\nВсего: ${problems.length}. Правила описаны в docs/TESTING.md.`);
  process.exit(1);
}

console.log('Тесты в порядке: запрещённых практик не найдено.');
