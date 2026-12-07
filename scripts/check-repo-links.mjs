#!/usr/bin/env node
/**
 * Страж адреса репозитория.
 *
 * Адрес живёт в одном месте — `src/utils/brand.ts` (константа `REPOSITORY_URL`).
 * Из него выводится `BRAND.links`, `HTTP-Referer` и путь GitHub Releases API.
 * Но есть файлы, которые TypeScript не читает и не может прочитать:
 * `package.json`, `NOTICE`, `SECURITY.md`, issue-конфиг и текстовые уведомления
 * сборки. Там адрес — литерал, и без стража он разъезжается
 * молча: карточка обновлений продолжает ходить на старый репозиторий и отвечает
 * «актуально» навсегда.
 *
 * Проверяется:
 *  1. ни одного адреса «наших» репозиториев (`pravinandrey-ui/*`),
 *     кроме объявленного в `BRAND`;
 *  2. ни одного упоминания домена-призрака — домена не существует, а витрина,
 *     обещающая его, врёт. Сам домен записан один раз — в `FORBIDDEN_DOMAIN`:
 *     в тексте файла он записан с `\.` и потому стражем не находится;
 *  3. `BRAND.slug` остаётся `orichalc-logos`: это имя IndexedDB, префикс ключей и
 *     формат конвертов, его переименование отнимает хранилище у существующих книг.
 *
 * Запуск: `pnpm run lint:repo-links`. Без зависимостей — как остальные стражи.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRAND_FILE = 'src/utils/brand.ts';
/** Слаг данных: менять нельзя, это идентичность хранилища, а не имя репозитория. */
const EXPECTED_SLUG = 'orichalc-logos';
/** Владельцы, чьи адреса считаются «нашими» и обязаны совпадать с `BRAND`. */
const OWN_OWNERS = new Set(['pravinandrey-ui']);
/** Каталоги, которых проверка не касается: сборка, зависимости, метаданные. */
const SKIP_DIRS = new Set([
  '.git',
  '.dyad',
  '.analytics',
  'node_modules',
  'dist',
  'dist-ssr',
  'test-results',
  'playwright-report',
]);
/** Файлы, где адреса зависимостей — норма, а не наш репозиторий. */
const SKIP_FILES = new Set(['package-lock.json', 'pnpm-lock.yaml']);
const TEXT_EXTENSIONS = new Set([
  '.md',
  '.json',
  '.yml',
  '.yaml',
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.html',
  '.toml',
  '.rs',
  '.txt',
  '.css',
]);

const problems = [];

function report(message) {
  problems.push(message);
}

const brandSource = readFileSync(path.join(ROOT, BRAND_FILE), 'utf8');
const repositoryMatch = brandSource.match(
  /REPOSITORY_URL\s*=\s*'(https:\/\/github\.com\/[^']+)'/
);
if (!repositoryMatch) {
  console.error(`${BRAND_FILE}: не найдена константа REPOSITORY_URL — стражу не с чем сверяться.`);
  process.exit(1);
}
const repositoryUrl = repositoryMatch[1];
const expectedPath = new URL(repositoryUrl).pathname.replace(/^\//, '');

const slugMatch = brandSource.match(/slug:\s*'([^']+)'/);
if (!slugMatch) {
  report(`${BRAND_FILE}: не найден BRAND.slug`);
} else if (slugMatch[1] !== EXPECTED_SLUG) {
  report(
    `${BRAND_FILE}: BRAND.slug = ${JSON.stringify(slugMatch[1])}, ожидается ${JSON.stringify(EXPECTED_SLUG)} — ` +
      'это имя IndexedDB и префикс ключей, переименование отнимает хранилище у существующих книг'
  );
}

const OWN_REPO_RE = /github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/g;
const FORBIDDEN_DOMAIN = /orichalc-logos\.app/;
/**
 * Домен-призрак в склейке: этот же страж сканирует собственный текст, поэтому
 * литерал домена здесь был бы найден и превратился в «упоминание» навсегда.
 * Единственное место, где домен описан как запрет, — `FORBIDDEN_DOMAIN`.
 */
const GHOST_HOST = 'orichalc-logos' + '.app';

/** Все текстовые файлы репозитория: обход без зависимостей и сборки. */
function collectFiles(dir, prefix = '') {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const rel = prefix ? `${prefix}/${entry}` : entry;
    if (statSync(full).isDirectory()) {
      if (SKIP_DIRS.has(entry)) continue;
      out.push(...collectFiles(full, rel));
      continue;
    }
    if (SKIP_FILES.has(entry)) continue;
    if (!TEXT_EXTENSIONS.has(path.extname(entry))) continue;
    out.push(rel);
  }
  return out;
}

for (const relPath of collectFiles(ROOT)) {
  const text = readFileSync(path.join(ROOT, relPath), 'utf8');
  for (const match of text.matchAll(OWN_REPO_RE)) {
    const [, owner, repo] = match;
    if (!OWN_OWNERS.has(owner)) continue;
    const found = `${owner}/${repo}`;
    if (found !== expectedPath) {
      report(`${relPath}: адрес ${found} не совпадает с BRAND (${expectedPath})`);
    }
  }
  if (FORBIDDEN_DOMAIN.test(text)) {
    report(`${relPath}: упомянут домен ${GHOST_HOST} — домена не существует`);
  }
}

if (problems.length > 0) {
  console.error('Страж адресов нашёл расхождения:\n');
  for (const problem of problems) console.error(`  • ${problem}`);
  console.error(`\nВсего проблем: ${problems.length}. Адрес один: ${repositoryUrl}`);
  process.exit(1);
}

console.log(
  `Адреса согласованы: репозиторий ${expectedPath}, слаг данных ${EXPECTED_SLUG}, домена-призрака нет.`
);
