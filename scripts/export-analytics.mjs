#!/usr/bin/env node
/**
 * Выгрузка исходников в один markdown — для внешнего анализа.
 *
 * Склеивает код приложения (`src/**`, расширения `.ts` и `.tsx`: логика,
 * пайплайны, агенты, промпты, сторы, интерфейс), скрипты-стражи (`scripts/**`,
 * `.mjs`) и корневые конфиги в `.analytics/for_analitics.md`.
 *
 * Каталог `.analytics/` локальный: в git он не уходит (внутри лежит собственный
 * `.gitignore` со `*`), а `grep`/`ripgrep` уважают `.gitignore` и файл не видят.
 *
 * Список файлов не задан руками — он собирается из файловой системы при каждом
 * запуске, поэтому новые и изменённые `.ts` попадают в выгрузку сами.
 *
 * Запуск: `npm run report:analytics`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = '.analytics';
const OUT_NAME = 'for_analitics.md';
const OUT_GITIGNORE = '# Локальная выгрузка для аналитики: в git не уходит, в поиск не попадает.\n*\n';

/** Откуда берём код: каталог и расширения, которые в нём считаются исходником. */
const SOURCES = [
  { dir: 'src', extensions: ['.ts', '.tsx'] },
  { dir: 'scripts', extensions: ['.mjs'] },
];

/** Корневые файлы: без них не читаются алиасы, шрифты и команды сборки. */
const EXTRA_FILES = [
  'index.html',
  'package.json',
  'vite.config.ts',
  'tailwind.config.ts',
  'tsconfig.app.json',
];

/** Служебные каталоги — не исходники. */
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-ssr',
  '.git',
  '.analytics',
  'test-results',
  'playwright-report',
  'playwright',
  '.vscode',
  '.idea',
]);

/** Тесты в выгрузку не идут: анализу нужна логика, а не проверки. `true` — включить. */
const INCLUDE_TESTS = false;

/** Расширение → язык fenced-блока в markdown. */
const LANG_BY_EXT = {
  ts: 'ts',
  tsx: 'tsx',
  mjs: 'js',
  js: 'js',
  json: 'json',
  html: 'html',
  css: 'css',
};

const toPosix = path => path.split('\\').join('/');

/** Рекурсивный обход: только файлы, служебные каталоги пропускаются. */
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

const isTest = rel => rel.includes('/__tests__/') || /\.(test|spec)\.tsx?$/.test(rel);

/** Состав выгрузки: обход файловой системы + корневые файлы, порядок — по пути. */
function collectPaths() {
  const paths = new Set();
  for (const source of SOURCES) {
    for (const full of walk(resolve(ROOT, source.dir))) {
      const rel = toPosix(relative(ROOT, full));
      if (!source.extensions.some(ext => rel.endsWith(ext))) continue;
      if (!INCLUDE_TESTS && isTest(rel)) continue;
      paths.add(rel);
    }
  }
  for (const rel of EXTRA_FILES) {
    if (existsSync(resolve(ROOT, rel))) paths.add(rel);
  }
  return [...paths].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Забор длиннее самого длинного ряда обратных кавычек в файле: разметку не рвёт. */
function fenceFor(content) {
  let longest = 0;
  for (const run of content.match(/`+/g) ?? []) longest = Math.max(longest, run.length);
  return '`'.repeat(Math.max(3, longest + 1));
}

const languageOf = rel => LANG_BY_EXT[rel.split('.').pop()] ?? '';

/** Область — первый уровень: по ней видно карту кода (`src/agents`, `src/utils`). */
function areaOf(rel) {
  const parts = rel.split('/');
  if (parts[0] !== 'src') return parts[0];
  return parts.length > 2 ? `src/${parts[1]}` : 'src (корень)';
}

const formatSize = bytes =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} МБ`
    : `${Math.round(bytes / 1024)} КБ`;

function readCommit() {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return 'не определён';
  }
}

const entries = collectPaths().map(rel => {
  const content = readFileSync(resolve(ROOT, rel), 'utf8');
  return {
    path: rel,
    content,
    lines: content.split('\n').length,
    bytes: Buffer.byteLength(content, 'utf8'),
  };
});

const totalLines = entries.reduce((sum, entry) => sum + entry.lines, 0);
const totalBytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
const commit = readCommit();

const areas = new Map();
for (const entry of entries) {
  const area = areaOf(entry.path);
  const acc = areas.get(area) ?? { files: 0, lines: 0 };
  areas.set(area, { files: acc.files + 1, lines: acc.lines + entry.lines });
}
const areasBySize = [...areas.entries()].sort((a, b) => b[1].lines - a[1].lines);

const header = [
  '# Исходный код одним файлом',
  '',
  '> Собрано скриптом `scripts/export-analytics.mjs` — правка руками бессмысленна:',
  '> следующая выгрузка перезапишет файл. Живёт только локально: `.analytics/`',
  '> не попадает ни в git, ни в поиск.',
  '',
  `- файлов: **${entries.length}**`,
  `- строк: **${totalLines}**`,
  `- размер: **${formatSize(totalBytes)}**`,
  `- коммит: \`${commit}\``,
  `- собрано: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
  '',
  'Состав: `src/**/*.{ts,tsx}` (логика, пайплайны, агенты, промпты, сторы, интерфейс),',
  '`scripts/**/*.mjs` (стражи и отчёты), корневые конфиги. Тесты не включены.',
  '',
].join('\n');

const areaTable = [
  '## Области',
  '',
  '| Область | Файлов | Строк |',
  '| --- | ---: | ---: |',
  ...areasBySize.map(([area, stat]) => `| \`${area}\` | ${stat.files} | ${stat.lines} |`),
  '',
].join('\n');

const contents = [
  '## Содержание',
  '',
  '| № | Файл | Строк |',
  '| ---: | --- | ---: |',
  ...entries.map((entry, index) => `| ${index + 1} | \`${entry.path}\` | ${entry.lines} |`),
  '',
].join('\n');

const sections = entries
  .map(entry => {
    const fence = fenceFor(entry.content);
    const code = entry.content.endsWith('\n') ? entry.content.slice(0, -1) : entry.content;
    return [`## ${entry.path}`, '', `${fence}${languageOf(entry.path)}`, code, fence, ''].join('\n');
  })
  .join('\n');

const markdown = `${header}\n${areaTable}\n${contents}\n${sections}`;

const outDir = resolve(ROOT, OUT_DIR);
mkdirSync(outDir, { recursive: true });
// Собственный `.gitignore` со `*` пишется при каждом запуске: правило не может потеряться.
writeFileSync(join(outDir, '.gitignore'), OUT_GITIGNORE, 'utf8');
const outPath = join(outDir, OUT_NAME);
writeFileSync(outPath, markdown, 'utf8');

console.log('Выгрузка исходников для аналитики\n');
console.log(`  файлов:  ${entries.length}`);
console.log(`  строк:   ${totalLines}`);
console.log(`  размер:  ${formatSize(Buffer.byteLength(markdown, 'utf8'))}`);
console.log(`  коммит:  ${commit}`);
console.log(`  файл:    ${toPosix(relative(ROOT, outPath))}\n`);
console.log('Крупнейшие области:');
for (const [area, stat] of areasBySize.slice(0, 5)) {
  console.log(`  ${String(stat.lines).padStart(6)}  ${area} (${stat.files})`);
}
