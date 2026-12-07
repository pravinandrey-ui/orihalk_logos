#!/usr/bin/env node
/**
 * Срез контекста: markdown по узлам графа вместо чтения файла целиком.
 *
 * Задача, а не «весь проект»: срез собирается от **узлов задача-центра** —
 * файла или имени экспорта — и доносит только то, что нужно для решения:
 *
 *  - центр: файл целиком, если он меньше 300 строк, иначе сигнатуры экспортов
 *    плюс регион вокруг нужного символа (тела не печатаются);
 *  - вызывающие: сигнатура и **строки вызова**, а не тела;
 *  - зависимости: сигнатуры экспортов — «что этот файл обещает»;
 *  - тесты: только для публичного контракта (`utils/`, `data/`, `agents/`).
 *
 * Бюджет — **в символах**, а не в токенах: токены разной моделью считаются
 * по-разному и проверить их нечем, а символы — факт. Усечение всегда названо:
 * последняя строка говорит, сколько символов из бюджета занято и что не вошло.
 * Тихое усечение запрещено — иначе срез выглядит полным, когда он неполный.
 *
 * Запуск: `pnpm run ctx:slice useBookStore --hops=1 [--budget=20000]`.
 * Граф читается из `.ctx/graph.json` (`pnpm run ctx:graph`), а тексты — из
 * исходников: артефакт хранит структуру, а не копию кода.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const GRAPH_FILE = path.join(ROOT, '.ctx', 'graph.json');

/** Бюджет среза — прецедент `INDEX_CHAR_BUDGET`: бюджет в символах. */
const CTX_CHAR_BUDGET = 20000;
/** Файл центра целиком печатается только до этого размера. */
const SEED_FULL_LINES = 300;
/** Регион вокруг символа: сколько строк до и после объявления. */
const REGION_BEFORE = 12;
const REGION_AFTER = 25;
const CALL_LINES_MAX = 8;
const LINE_MAX = 200;
const SIGNATURE_RE =
  /^\s*export\s+(?:declare\s+)?(?:default\s+)?(?:async\s+)?(?:function|const|let|class|interface|type|enum)\s+[A-Za-z_$][\w$]*/;

const PUBLIC_ROOTS = ['utils/', 'data/', 'agents/'];

function fail(message) {
  console.error(message);
  process.exit(1);
}

function short(text, limit = LINE_MAX) {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

function parseArguments(argv) {
  const seeds = [];
  let hops = 1;
  let budget = CTX_CHAR_BUDGET;
  for (const argument of argv) {
    const hopsMatch = argument.match(/^--hops=(\d+)$/);
    if (hopsMatch) {
      hops = Math.min(Math.max(Number(hopsMatch[1]), 1), 2);
      continue;
    }
    const budgetMatch = argument.match(/^--budget=(\d+)$/);
    if (budgetMatch) {
      budget = Math.max(Number(budgetMatch[1]), 1000);
      continue;
    }
    if (argument.startsWith('--')) fail(`Неизвестный флаг: ${argument}. Есть --hops=1|2 и --budget=<символы>.`);
    seeds.push(argument);
  }
  if (seeds.length === 0) {
    fail('Нужен хотя бы один узел: `pnpm run ctx:slice useBookStore --hops=1`.');
  }
  return { seeds, hops, budget };
}

function loadGraph() {
  if (!existsSync(GRAPH_FILE)) {
    fail('Граф не построен: выполните `pnpm run ctx:graph` — он пишет .ctx/graph.json.');
  }
  try {
    return JSON.parse(readFileSync(GRAPH_FILE, 'utf8'));
  } catch (error) {
    return fail(`Не прочитать .ctx/graph.json: ${error instanceof Error ? error.message : String(error)}.`);
  }
}

/** Узел по имени файла (`stores/useBookStore`, `useBookStore`) или экспорта. */
function resolveSeed(seed, graph) {
  const clean = seed.replace(/^src\//, '').replace(/\.(ts|tsx)$/, '');
  const file = graph.files.find(candidate => {
    const withoutExtension = candidate.path.replace(/\.(ts|tsx)$/, '');
    return withoutExtension === clean || withoutExtension.endsWith(`/${clean}`);
  });
  if (file) return { file: file.path, symbol: null };
  const owner = graph.files.find(candidate => candidate.exports.some(item => item.name === seed));
  if (owner) return { file: owner.path, symbol: seed };
  return null;
}

function readSource(filePath) {
  return readFileSync(path.join(SRC, filePath), 'utf8');
}

function splitLines(text) {
  return text.split('\n').map(line => line.replace(/\r$/, ''));
}

/** Обрезает блок до остатка бюджета, называя то, что не вошло. */
function makeBudget(budget) {
  const blocks = [];
  const skipped = [];
  let used = 0;
  return {
    add(label, text) {
      if (used >= budget) {
        skipped.push(label);
        return;
      }
      const remaining = budget - used;
      if (text.length <= remaining) {
        blocks.push(text);
        used += text.length;
        return;
      }
      const cut = text.slice(0, Math.max(remaining - 60, 0));
      blocks.push(`${cut}\n… [обрезано по бюджету: ${label}]`);
      used = budget;
      skipped.push(label);
    },
    result() {
      return { text: blocks.join('\n\n'), used, skipped };
    },
  };
}

function signatureLines(text) {
  return splitLines(text)
    .map((line, index) => ({ line, number: index + 1 }))
    .filter(item => SIGNATURE_RE.test(item.line))
    .map(item => `  L${item.number}: ${short(item.line.trim())}`);
}

function centerBlock(file, symbol) {
  const text = readSource(file.path);
  const lines = splitLines(text);
  const header = [
    `### ${file.path}`,
    `строк: ${file.lines} · символов: ${file.chars} · вход: ${file.fanIn} · выход: ${file.fanOut}`,
  ];
  if (file.lines <= SEED_FULL_LINES) {
    return [...header, '', '```ts', text.trimEnd(), '```'].join('\n');
  }
  const signatures = signatureLines(text);
  const parts = [
    ...header,
    '',
    `Файл больше ${SEED_FULL_LINES} строк — тела не печатаются, только сигнатуры экспортов.`,
    '',
    ...signatures,
  ];
  if (symbol) {
    const declaration = file.exports.find(item => item.name === symbol);
    if (declaration) {
      const from = Math.max(declaration.line - REGION_BEFORE, 1);
      const to = Math.min(declaration.line + REGION_AFTER, lines.length);
      parts.push('', `Регион вокруг ${symbol} (${from}–${to}):`, '```ts', ...lines.slice(from - 1, to), '```');
    }
  }
  return parts.join('\n');
}

/** Строки вызова: имя символа и импорт — без тел функций. */
function callLines(filePath, names) {
  const text = readSource(filePath);
  const out = [];
  const lines = splitLines(text);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const hit = names.some(name => new RegExp(`(^|[^A-Za-z0-9_$])${name}([^A-Za-z0-9_$]|$)`).test(line));
    if (!hit) continue;
    out.push(`  L${index + 1}: ${short(line.trim())}`);
    if (out.length >= CALL_LINES_MAX) {
      out.push('  …');
      return out;
    }
  }
  return out;
}

function neighbors(paths, graph, importers) {
  const found = new Set();
  for (const target of paths) {
    const file = graph.files.find(candidate => candidate.path === target);
    for (const dependency of file?.imports ?? []) found.add(dependency);
    for (const caller of importers.get(target) ?? []) found.add(caller);
  }
  return found;
}

function run() {
  const { seeds, hops, budget } = parseArguments(process.argv.slice(2));
  const graph = loadGraph();
  const byPath = new Map(graph.files.map(file => [file.path, file]));
  const importers = new Map();
  for (const file of graph.files) {
    for (const dependency of file.imports) {
      if (!importers.has(dependency)) importers.set(dependency, new Set());
      importers.get(dependency).add(file.path);
    }
  }

  const resolved = [];
  for (const seed of seeds) {
    const node = resolveSeed(seed, graph);
    if (!node) {
      fail(`Узел не найден: ${seed}. Это либо путь файла (без .ts), либо имя экспорта — список даёт pnpm run ctx:graph.`);
    }
    resolved.push({ seed, ...node });
  }

  const centers = [...new Set(resolved.map(node => node.file))];
  const centerExports = new Set();
  for (const center of centers) {
    for (const declaration of byPath.get(center)?.exports ?? []) centerExports.add(declaration.name);
  }
  for (const node of resolved) if (node.symbol) centerExports.add(node.symbol);

  // Что искать в строках вызывающих: имена экспортов центра и имена его модулей
  // (так видно строку `import … from './useBookStore'` и вызов по имени).
  const callNames = [...centerExports, ...centers.map(center => path.basename(center).replace(/\.tsx?$/, ''))];

  const layers = [];
  let frontier = new Set(centers);
  const seen = new Set(centers);
  for (let hop = 1; hop <= hops; hop += 1) {
    const layer = [...neighbors(frontier, graph, importers)].filter(file => !seen.has(file));
    for (const file of layer) seen.add(file);
    layers.push(layer);
    frontier = new Set(layer);
  }

  const sink = makeBudget(budget);
  const title = resolved.map(node => (node.symbol ? node.symbol : node.file)).join(', ');
  sink.add(
    'шапка',
    [
      `# Срез: ${title}`,
      `шагов: ${hops} · файлов в срезе: ${seen.size} · бюджет: ${budget} символов`,
      'Собран `pnpm run ctx:slice` — это не дамп проекта, а ответ на задачу.',
    ].join('\n')
  );

  sink.add(
    'центр',
    ['## Узел задачи-центра', ...resolved.map(node => centerBlock(byPath.get(node.file), node.symbol))].join('\n\n')
  );

  for (let hop = 1; hop <= layers.length; hop += 1) {
    const layer = layers[hop - 1];
    if (layer.length === 0) continue;
    const callerFiles = layer.filter(file => centers.some(center => (importers.get(center) ?? new Set()).has(file)));
    const dependencyFiles = layer.filter(file => centers.some(center => (byPath.get(center)?.imports ?? []).includes(file)));

    if (callerFiles.length > 0) {
      const blocks = callerFiles.sort().map(file => {
        const lines = callLines(file, callNames);
        return [`### ${file}`, ...(lines.length > 0 ? lines : ['  (совпадений по имени нет — вызов через переменную)'])].join('\n');
      });
      sink.add(`вызывающие (шаг ${hop})`, [`## Вызывающие — шаг ${hop}`, ...blocks].join('\n\n'));
    }

    if (dependencyFiles.length > 0) {
      const blocks = dependencyFiles.sort().map(file => {
        const signatures = signatureLines(readSource(file));
        return [`### ${file}`, ...(signatures.length > 0 ? signatures : ['  (экспортов нет)'])].join('\n');
      });
      sink.add(`зависимости (шаг ${hop})`, [`## Зависимости — шаг ${hop}`, ...blocks].join('\n\n'));
    }

    const other = layer.filter(file => !callerFiles.includes(file) && !dependencyFiles.includes(file));
    if (other.length > 0) {
      sink.add(
        `соседи (шаг ${hop})`,
        [
          `## Соседи — шаг ${hop}`,
          'Связаны с центром, но не вызывают его и не вызываются им; тела не печатаются.',
          ...other.sort().map(file => `  ${file}`),
        ].join('\n')
      );
    }
  }

  const publicSeed = centers.some(center => PUBLIC_ROOTS.some(root => center.startsWith(root)));
  if (publicSeed) {
    const bases = centers.map(center => path.basename(center).replace(/\.tsx?$/, ''));
    const tests = graph.files
      .filter(file => file.path.includes('__tests__'))
      .filter(file => bases.some(base => file.path.includes(base)))
      .map(file => file.path)
      .sort();
    if (tests.length > 0) {
      sink.add('тесты', ['## Тесты', ...tests.map(file => `  ${file}`)].join('\n'));
    }
  }

  const { text, used, skipped } = sink.result();
  console.log(text);
  console.log('');
  const truncated = skipped.length > 0 ? `усечено: ${skipped.join(', ')}` : 'усечено: нет';
  console.log(`срез: ${used} символов из бюджета ${budget}, ${truncated}`);
}

run();
