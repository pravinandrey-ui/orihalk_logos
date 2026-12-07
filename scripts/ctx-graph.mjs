#!/usr/bin/env node
/**
 * Граф зависимостей `src/` — ответ на вопрос «сколько стоит прочитать файл».
 *
 * Зачем граф, а не «прочитать файл целиком»: строки говорят, помещается ли файл
 * в голову, а **символы** говорят, сколько стоит его чтение. `useBookStore.ts`
 * (1609 строк, ~59 тыс. символов) и `appReleases.ts` (1028 строк, ~62 тыс.
 * символов) по строкам почти равны, а по стоимости чтения — оба дорогие; зато
 * `LibraryImportWizard.tsx` (1192 строки, ~47 тыс.) вырос на разметке, а не на
 * данных. Поэтому отчёт печатает символы, fan-in и fan-out, а не «кто длиннее».
 *
 * Что считается:
 *  - **узлы** — файлы `src/**\/*.ts(x)` и их экспорты (имя, вид, строка);
 *  - **рёбра** — `import … from`, `export … from`, динамический `import('…')`;
 *    спецификаторы резолвит сам компилятор (`ts.resolveModuleName`), поэтому
 *    алиас `@/…`, `index.ts` и `./x` расширения работают без второй таблицы;
 *  - **ссылки на экспорт** — вхождения имени во **всех** файлах `src/` минус
 *    файл-объявление, плюс упоминания вне `src/` (`scripts/`, `e2e-tests/`,
 *    `server/`, `api/`, `vite-plugins/`, `launcher/`). Сервер считался не зря:
 *    первая версия эвристики объявила мёртвым `proxyKeyErrorMessage`, который
 *    жил в `server/providers/handlers.ts`.
 *  - **два разных нуля, которые нельзя складывать.** `deadExports` — объявление
 *    и есть единственное употребление имени: код мёртв целиком. `narrowExports` —
 *    имя живёт в своём файле: код работает, лишним является только `export`.
 *    Первая версия отчёта называла мёртвыми оба случая и печатала «728 мёртвых
 *    экспортов» там, где мёртвых не было ни одного (`docs/CONTEXT_AUDIT.md`).
 *
 * Артефакт — `.ctx/graph.json` (вне git): тот же граф читает `ctx:slice`, а
 * `report:health` показывает стоимость контекста. Кеша между запусками нет:
 * 1323 файла разбираются за секунды, а кеш пришлось бы инвалидировать.
 *
 * Запуск: `pnpm run ctx:graph` — пишет артефакт и печатает отчёт одной таблицей.
 * Только `typescript` из devDependencies: новая зависимость потребовала бы
 * `THIRD_PARTY_NOTICES.md` и `lint:license`.
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const CTX_DIR = path.join(ROOT, '.ctx');
const GRAPH_FILE = path.join(CTX_DIR, 'graph.json');
const CONFIG_FILE = path.join(ROOT, 'tsconfig.app.json');
const SCHEMA_VERSION = 2;

/** Каталоги, где на экспорт может ссылаться кто-то кроме `src/`. */
const REFERENCE_ROOTS = ['scripts', 'e2e-tests', 'server', 'api', 'vite-plugins', 'launcher'];

/** Сколько строк печатать в отчёте: полный список остаётся в `graph.json`. */
const REPORT_TOP = 10;
const REPORT_DEAD = 40;

const CODE_RE = /\.(ts|tsx)$/;
const IDENTIFIER_RE = /[A-Za-z_$][A-Za-z0-9_$]*/g;
const DYNAMIC_IMPORT_RE = /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

const toPosix = value => value.split(path.sep).join('/');

function collect(dir, filter, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === '.ctx') continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      collect(full, filter, out);
      continue;
    }
    if (filter(entry)) out.push(full);
  }
  return out;
}

/** Путь относительно `src/`; `null` — файл вне `src` (внешний или служебный). */
function srcRelative(fileName) {
  const relative = toPosix(path.relative(SRC, fileName));
  return relative.startsWith('..') ? null : relative;
}

/** Опции из `tsconfig.app.json`: алиас `@/…` и `jsx` резолвятся как в сборке. */
function compilerOptions() {
  const read = ts.readConfigFile(CONFIG_FILE, ts.sys.readFile);
  if (read.error) {
    throw new Error(
      `не прочитать ${path.relative(ROOT, CONFIG_FILE)}: ${ts.flattenDiagnosticMessageText(read.error.messageText, ' ')}`
    );
  }
  return ts.parseJsonConfigFileContent(read.config, ts.sys, ROOT).options;
}

/**
 * Спецификатор → путь внутри `src`. Внешние пакеты и не-код (`authorsCatalog.json`
 * — данные, а не узел графа) рёбер не дают: узел графа — только `.ts`/`.tsx`.
 */
function resolveSpecifier(specifier, fromFile, options) {
  const resolved = ts.resolveModuleName(specifier, fromFile, options, ts.sys).resolvedModule;
  if (!resolved || resolved.isExternalLibraryImport) return null;
  if (!CODE_RE.test(resolved.resolvedFileName)) return null;
  return srcRelative(resolved.resolvedFileName);
}

function hasExportModifier(node) {
  if (!ts.canHaveModifiers(node)) return false;
  return (ts.getModifiers(node) ?? []).some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword);
}

/** Экспорты файла: имя, вид и строка объявления — их печатает `ctx:slice`. */
function exportsOf(sourceFile) {
  const found = [];
  const lineOf = node => sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
  const push = (name, kind, node) => found.push({ name, kind, line: lineOf(node) });

  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      if (hasExportModifier(statement)) push(statement.name.text, 'function', statement);
      continue;
    }
    if (ts.isClassDeclaration(statement) && statement.name) {
      if (hasExportModifier(statement)) push(statement.name.text, 'class', statement);
      continue;
    }
    if (ts.isInterfaceDeclaration(statement)) {
      if (hasExportModifier(statement)) push(statement.name.text, 'interface', statement);
      continue;
    }
    if (ts.isTypeAliasDeclaration(statement)) {
      if (hasExportModifier(statement)) push(statement.name.text, 'type', statement);
      continue;
    }
    if (ts.isEnumDeclaration(statement)) {
      if (hasExportModifier(statement)) push(statement.name.text, 'enum', statement);
      continue;
    }
    if (ts.isVariableStatement(statement) && hasExportModifier(statement)) {
      const kind = (statement.declarationList.flags & ts.NodeFlags.Const) === ts.NodeFlags.Const ? 'const' : 'let';
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) push(declaration.name.text, kind, statement);
      }
      continue;
    }
    if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) push(element.name.text, 'reexport', statement);
    }
  }
  return found;
}

/** Рёбра импорта: статические `import`/`export … from` и динамический `import()`. */
function importsOf(sourceFile, options) {
  const targets = new Set();
  const add = specifier => {
    if (!specifier) return;
    const resolved = resolveSpecifier(specifier, sourceFile.fileName, options);
    if (resolved) targets.add(resolved);
  };
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) {
      if (statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
        add(statement.moduleSpecifier.text);
      }
    }
  }
  DYNAMIC_IMPORT_RE.lastIndex = 0;
  let match;
  while ((match = DYNAMIC_IMPORT_RE.exec(sourceFile.text)) !== null) add(match[1]);
  return [...targets].sort();
}

/**
 * Текст без комментариев: имя в объяснении — не употребление.
 *
 * Без этого шага «объявлено и ни разу не употреблено» не отличить от «живого»:
 * `coverArtistChannel` и `useAgentConfigsForSet` упоминались только в шапке
 * своего файла и выглядели используемыми (`docs/CONTEXT_AUDIT.md`, 173-я).
 * Приближение осознанное: `//` внутри строки (адрес, схема) может срезать
 * остаток строки, поэтому найденные кандидаты всё равно проверяются глазами.
 */
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:"'`])\/\/[^\n]*/g, '$1 ');
}

/** Идентификаторы одного файла: один проход вместо регэкспа на каждый экспорт. */
function identifierCounts(text) {
  const counts = new Map();
  const identifiers = stripComments(text).match(IDENTIFIER_RE);
  if (!identifiers) return counts;
  for (const identifier of identifiers) counts.set(identifier, (counts.get(identifier) ?? 0) + 1);
  return counts;
}

/** Текст всех файлов каталогов-ссылок: упоминание вне `src` отменяет «мёртвый». */
function referenceCounts(roots) {
  const counts = new Map();
  for (const root of roots) {
    const dir = path.join(ROOT, root);
    let files;
    try {
      files = collect(dir, entry => CODE_RE.test(entry));
    } catch {
      continue; // Каталога нет (`api/`, `vite-plugins/` бывают пустыми) — не ошибка.
    }
    for (const file of files) {
      const identifiers = stripComments(readFileSync(file, 'utf8')).match(IDENTIFIER_RE);
      if (!identifiers) continue;
      for (const identifier of identifiers) counts.set(identifier, (counts.get(identifier) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Граф целиком. Экспортируется, потому что `report:health` печатает ту же
 * стоимость контекста, а второй сборщик разошёлся бы с этим.
 */
export function buildGraph() {
  const options = compilerOptions();
  const roots = collect(SRC, entry => CODE_RE.test(entry));
  const program = ts.createProgram(roots, options);
  const references = referenceCounts(REFERENCE_ROOTS);
  const own = new Map();
  const files = [];

  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    const relative = srcRelative(sourceFile.fileName);
    if (!relative) continue;
    const text = sourceFile.text;
    files.push({
      path: relative,
      chars: text.length,
      lines: text.split('\n').length,
      imports: importsOf(sourceFile, options),
      exports: exportsOf(sourceFile),
    });
    own.set(relative, identifierCounts(text));
  }

  files.sort((left, right) => (left.path < right.path ? -1 : 1));

  const totals = new Map();
  for (const counts of own.values()) {
    for (const [name, count] of counts) totals.set(name, (totals.get(name) ?? 0) + count);
  }

  let edges = 0;
  let exportCount = 0;
  const dead = [];
  const narrow = [];
  for (const file of files) {
    edges += file.imports.length;
    exportCount += file.exports.length;
    const localCounts = own.get(file.path) ?? new Map();
    for (const declaration of file.exports) {
      const insideOwnFile = localCounts.get(declaration.name) ?? 0;
      const insideSrc = (totals.get(declaration.name) ?? 0) - insideOwnFile;
      const outsideSrc = references.get(declaration.name) ?? 0;
      if (insideSrc > 0 || outsideSrc > 0) continue;
      // Два разных случая, которые нельзя мешать в одном числе:
      //  - объявление и есть единственное употребление — символ мёртв целиком;
      //  - имя живёт в своём файле — код работает, лишним является только
      //    `export`: контракт шире, чем нужно (снимать его — отдельная работа).
      const item = {
        file: file.path,
        name: declaration.name,
        kind: declaration.kind,
        line: declaration.line,
      };
      if (insideOwnFile <= 1) dead.push(item);
      else narrow.push(item);
    }
  }

  const fanIn = new Map(files.map(file => [file.path, 0]));
  for (const file of files) {
    for (const target of file.imports) {
      if (fanIn.has(target)) fanIn.set(target, (fanIn.get(target) ?? 0) + 1);
    }
  }
  for (const file of files) {
    file.fanIn = fanIn.get(file.path) ?? 0;
    file.fanOut = file.imports.length;
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    summary: {
      files: files.length,
      edges,
      exports: exportCount,
      deadExports: dead.length,
      narrowExports: narrow.length,
    },
    files,
    deadExports: dead,
    narrowExports: narrow,
  };
}

const pad = (value, width) => String(value).padStart(width);

/** Отчёт одной таблицей: сводка, стоимость контекста, кандидаты в мёртвые. */
export function graphReport(graph) {
  const lines = [];
  lines.push('Граф зависимостей src/');
  lines.push('');
  lines.push(`  файлов:                ${graph.summary.files}`);
  lines.push(`  рёбер импорта:         ${graph.summary.edges}`);
  lines.push(`  экспортов:             ${graph.summary.exports}`);
  lines.push(`  файлов больше ${graph.sizeLimit}:  ${graph.summary.overLimit}`);
  lines.push('');
  lines.push(`Стоимость контекста — топ-${REPORT_TOP} по символам:`);
  lines.push('  символы  строки  вход  выход  файл');
  const byChars = [...graph.files].sort((left, right) => right.chars - left.chars).slice(0, REPORT_TOP);
  for (const file of byChars) {
    lines.push(
      `  ${pad(file.chars, 7)}  ${pad(file.lines, 6)}  ${pad(file.fanIn, 4)}  ${pad(file.fanOut, 5)}  ${file.path}`
    );
  }
  const over = graph.files.filter(file => file.lines > graph.sizeLimit);
  if (over.length > 0) {
    lines.push('');
    lines.push(`Выше порога ${graph.sizeLimit} строк (долг, а не ошибка):`);
    for (const file of over) lines.push(`  ${pad(file.lines, 6)}  ${file.path} — читать срезом, а не целиком`);
  }
  lines.push('');
  lines.push(`Мёртвые экспорты (объявлено и ни разу не употреблено): ${graph.summary.deadExports}`);
  if (graph.summary.deadExports > 0) {
    const shown = graph.deadExports.slice(0, REPORT_DEAD);
    for (const item of shown) {
      lines.push(`  ${item.file}:${item.line}  ${item.name} (${item.kind})`);
    }
    if (graph.summary.deadExports > shown.length) {
      lines.push(`  … ещё ${graph.summary.deadExports - shown.length}: полный список — .ctx/graph.json`);
    }
  }
  lines.push('');
  lines.push(
    `Лишний export (имя живёт в своём файле, снаружи не нужно): ${graph.summary.narrowExports}`
  );
  if (graph.summary.narrowExports > 0) {
    const shown = graph.narrowExports.slice(0, REPORT_DEAD);
    for (const item of shown) {
      lines.push(`  ${item.file}:${item.line}  ${item.name} (${item.kind})`);
    }
    if (graph.summary.narrowExports > shown.length) {
      lines.push(`  … ещё ${graph.summary.narrowExports - shown.length}: полный список — .ctx/graph.json`);
    }
    lines.push('  Это не мёртвый код: код работает. Лишний `export` — контракт шире нужного.');
  }
  lines.push('');
  lines.push('Удаление — только по одному символу с нулём ссылок, пачкой не удаляют: docs/CONTEXT_ENGINEERING.md.');
  return lines.join('\n');
}

function main() {
  const unknown = process.argv.slice(2).filter(argument => argument.startsWith('--'));
  if (unknown.length > 0) {
    console.error(`Неизвестные флаги: ${unknown.join(' ')}. У графа флагов нет: отчёт печатается всегда.`);
    process.exit(1);
  }
  const graph = buildGraph();
  mkdirSync(CTX_DIR, { recursive: true });
  writeFileSync(GRAPH_FILE, `${JSON.stringify(graph, null, 1)}\n`, 'utf8');
  console.log(graphReport(graph));
  console.log('');
  console.log(`Граф записан: ${toPosix(path.relative(ROOT, GRAPH_FILE))}`);
}

// `report:health` импортирует `buildGraph` — тогда печатать и писать артефакт не
// нужно: отчёт собирает сам вызывающий.
const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();
