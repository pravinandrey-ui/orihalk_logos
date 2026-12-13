#!/usr/bin/env node
/**
 * Отчёт о здоровье кодовой базы — один экран, раз в итерацию.
 *
 * Показывает то, что двигает решения: топ файлов по строкам, **стоимость
 * контекста** (символы, а не токены — токены непроверяемы), долг `lint:size` и
 * размеры постоянного контекста (AI_RULES + README + ARCHITECTURE + реестр).
 *
 * Почему стоимость контекста отдельно от строк: строки отвечают «помещается ли
 * файл в голову», символы — «сколько стоит его прочитать». `data/appReleases.ts`
 * (1028 строк, ~62 тыс. символов) по строкам вдвое короче `useBookStore.ts`
 * (1609 строк, ~59 тыс. символов), а по цене чтения — тот же порядок.
 *
 * Числа долга и порог приходят из `scripts/sizeAllowlist.mjs` тем же импортом,
 * что у `lint:size` и `eslint.config.js`: третий список разъехался бы с первыми
 * двумя (так и случилось до итерации 172 — отчёт читал allowlist регэкспом из
 * `check-size.mjs`, где его никогда не было, и печатал ноль файлов долга).
 *
 * fan-in читается из `.ctx/graph.json`, если граф уже построен
 * (`pnpm run ctx:graph`); без графа отчёт честно печатает прочерк, а не ноль.
 *
 * Запуск: `pnpm run report:health`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const GRAPH_FILE = resolve(ROOT, '.ctx/graph.json');
const TOP_FILES = 10;
const TOP_COST = 5;
const DOCS = ['AI_RULES.md', 'README.md', 'docs/ARCHITECTURE.md', 'docs/prompts/registry.md'].filter(
  file => existsSync(resolve(ROOT, file))
);

function collect(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist' || entry === '.ctx') continue;
      collect(full, out);
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

/** fan-in из графа: `null` — граф не построен (не путать с «нет входящих»). */
function fanInMap() {
  if (!existsSync(GRAPH_FILE)) return null;
  try {
    const graph = JSON.parse(readFileSync(GRAPH_FILE, 'utf8'));
    return new Map(graph.files.map(file => [`src/${file.path}`, file.fanIn]));
  } catch {
    return null;
  }
}

const files = collect(resolve(ROOT, 'src')).map(file => {
  const text = readFileSync(file, 'utf8');
  // Ключи графа — posix-пути от корня (`src/stores/…`), поэтому и здесь posix.
  return { path: relative(ROOT, file).split(sep).join('/'), lines: text.split('\n').length, chars: text.length };
});

files.sort((a, b) => b.lines - a.lines);

const fanIn = fanInMap();
const totalLines = files.reduce((sum, file) => sum + file.lines, 0);
const totalChars = files.reduce((sum, file) => sum + file.chars, 0);

console.log('Здоровье кодовой базы\n');
console.log(`  файлов в src:        ${files.length}`);
console.log(`  всего строк:         ${totalLines}`);
console.log(`  всего символов:      ${totalChars}`);
console.log(`  самый большой:       ${files[0].lines} (${files[0].path})`);
console.log('');

console.log(`Топ-${TOP_FILES} по строкам:`);
for (const file of files.slice(0, TOP_FILES)) {
  console.log(`  ${String(file.lines).padStart(5)}  ${file.path}`);
}

console.log(`\nСтоимость контекста — топ-${TOP_COST} по символам${fanIn ? '' : ' (fan-in: постройте граф — pnpm run ctx:graph)'}:`);
const byChars = [...files].sort((a, b) => b.chars - a.chars).slice(0, TOP_COST);
for (const file of byChars) {
  const incoming = fanIn ? String(fanIn.get(file.path) ?? 0).padStart(3) : '  —';
  console.log(`  ${String(file.chars).padStart(7)} симв.  вход ${incoming}  ${file.path}`);
}

console.log('\nПостоянный контекст:');
let docsKb = 0;
for (const rel of DOCS) {
  const bytes = Buffer.byteLength(readFileSync(resolve(ROOT, rel), 'utf8'), 'utf8');
  docsKb += bytes / 1024;
  console.log(`  ${(bytes / 1024).toFixed(1).padStart(5)} КБ  ${rel}`);
}
console.log(`  ${docsKb.toFixed(1).padStart(5)} КБ  всего`);
