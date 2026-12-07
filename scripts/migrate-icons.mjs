#!/usr/bin/env node
/**
 * Механизм миграции иконок: переводит файл с `lucide-react` на реестр смыслов.
 *
 * Зачем скрипт, а не ручная правка: долг миграции — 246 файлов, и каждый из них
 * переводится одинаково (глиф → смысл → импорт из реестра). Ручная правка такого
 * объёма неминуемо разойдётся с реестром, а страж `lint:icons` потом покажет
 * расхождение уже после коммита. Скрипт делает ровно один шаг — «глифы этого
 * файла, у которых есть смысл» — и оставляет остальные строки нетронутыми.
 *
 * Что он НЕ делает: не придумывает смысл. Глиф без смысла в реестре остаётся в
 * `lucide-react` и попадает в отчёт: решение (новый смысл или существующий) —
 * авторское, его нельзя вывести из кода.
 *
 * Использование:
 *   npm run icons:migrate src/components/.../File.tsx          # показать план
 *   npm run icons:migrate src/components/.../File.tsx --write  # переписать файл
 *   npm run icons:migrate --all --write                        # весь долг
 *   npm run icons:migrate --all                                # отчёт по долгу
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, relative, resolve, sep } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SRC = resolve(ROOT, 'src');
const REGISTRY = resolve(SRC, 'components/icons/semantics');
const BASELINE_FILE = resolve(HERE, 'icon-migration-baseline.json');

const args = process.argv.slice(2);
const write = args.includes('--write');
const all = args.includes('--all');
const targets = args.filter(arg => !arg.startsWith('--'));

if (!all && targets.length === 0) {
  console.error(
    'Укажите файл (или несколько) или --all.\n' +
      '  npm run icons:migrate src/components/.../File.tsx [--write]\n' +
      '  npm run icons:migrate --all [--write]'
  );
  process.exit(1);
}

const relOf = file => relative(ROOT, file).split(sep).join('/');

/**
 * Карта «глиф → смысл» из обоих слоёв реестра. Порядок важен: предметные смыслы
 * (`semantics.ts`) приоритетнее утилитарных, поэтому при совпадении глифа
 * выбирается предметный — он и есть ответ на вопрос «что это значит здесь».
 */
function readGlyphToSense() {
  const map = new Map();
  for (const file of ['semantics.ts', 'uiGlyphs.ts']) {
    const source = readFileSync(resolve(SRC, 'components/icons', file), 'utf8');
    for (const match of source.matchAll(/export const ([A-Z][A-Z0-9_]*) = ([A-Za-z0-9_]+);/g)) {
      const [, sense, glyph] = match;
      if (!map.has(glyph)) map.set(glyph, sense);
    }
  }
  return map;
}

const glyphToSense = readGlyphToSense();
const baselineSource = JSON.parse(readFileSync(BASELINE_FILE, 'utf8'));
const baseline = new Set(baselineSource.files ?? []);

/** Разбор списка импорта: `A, type B as C` → имена и их типы. */
function parseImportList(list) {
  return list
    .split(',')
    .map(raw => raw.trim())
    .filter(Boolean)
    .map(raw => {
      const typeOnly = /^type\s+/.test(raw);
      const body = raw.replace(/^type\s+/, '');
      const [name, alias] = body.split(/\s+as\s+/).map(part => part.trim());
      return { name, alias: alias || name, typeOnly };
    });
}

/** Путь к реестру относительно файла: импорт остаётся обычным относительным. */
function registrySpecifier(file) {
  const rel = relative(dirname(file), REGISTRY).split(sep).join('/');
  return rel.startsWith('.') ? rel : `./${rel}`;
}

/**
 * Переписывает импорт `lucide-react` на реестр смыслов.
 *
 * Возвращает `null`, если переносить нечего (нет смыслов или нет импорта).
 * В `report.remaining` попадают глифы, у которых смысла нет: они остаются
 * прямым импортом, пока автор не решит, каким смыслом они являются.
 */
function migrateSource(rel, source) {
  const importPattern = /import\s*\{([^}]*)\}\s*from\s*'lucide-react';/g;
  const matches = [...source.matchAll(importPattern)];
  if (matches.length === 0) return null;

  const entries = matches.flatMap(match => parseImportList(match[1]));
  const renames = new Map();
  const keep = [];

  for (const entry of entries) {
    const sense = entry.typeOnly ? undefined : glyphToSense.get(entry.name);
    if (sense && !renames.has(entry.alias)) {
      renames.set(entry.alias, { sense, glyph: entry.name });
      continue;
    }
    keep.push(entry);
  }

  if (renames.size === 0) {
    return { changed: false, remaining: entries.filter(e => !e.typeOnly).map(e => e.name), renames };
  }

  // Коллизия имён: идентификатор смысла уже занят в файле — заменять нельзя,
  // иначе одно имя начнёт означать две разные вещи.
  const collisions = [...renames].filter(([alias, { sense }]) => {
    const used = new RegExp(`\\b${sense}\\b`).test(source);
    return used && alias !== sense;
  });
  for (const [alias] of collisions) renames.delete(alias);

  if (renames.size === 0) {
    return {
      changed: false,
      remaining: entries.filter(e => !e.typeOnly).map(e => e.name),
      renames,
      note: 'идентификаторы смыслов уже заняты в файле',
    };
  }

  const senseNames = [...new Set([...renames.values()].map(item => item.sense))].sort();
  const keptGlyphs = keep.filter(entry => !entry.typeOnly).map(entry => entry.alias);
  const keptTypes = keep.filter(entry => entry.typeOnly).map(entry => `type ${entry.alias}`);

  const importLines = [
    keptTypes.length > 0 ? `import type { ${keptTypes.map(t => t.replace(/^type\s+/, '')).join(', ')} } from 'lucide-react';` : '',
    keptGlyphs.length > 0
      ? `import { ${keptGlyphs.join(', ')} } from 'lucide-react';`
      : '',
    `import { ${senseNames.join(', ')} } from '${registrySpecifier(resolve(ROOT, rel))}';`,
  ].filter(Boolean);

  // Все импорты lucide-react вырезаются по отдельности, а консолидированный блок
  // встаёт на место первого: между ними могут стоять другие импорты, и замена
  // «от первого до последнего» съела бы их.
  const firstIndex = matches[0].index;
  const withoutImports = source.replace(
    /import\s*\{[^}]*\}\s*from\s*'lucide-react';[ \t]*\n?/g,
    ''
  );
  let next =
    withoutImports.slice(0, firstIndex) +
    importLines.join('\n') +
    '\n' +
    withoutImports.slice(firstIndex);

  // Употребления в разметке: импорт уже переписан, поэтому старых имён в нём нет.
  // Строки-комментарии пропускаются: в объяснениях пишут имя глифа («иконка
  // Sparkles»), и подмена сделала бы комментарий нечитаемым.
  next = next
    .split('\n')
    .map(line => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return line;
      let updated = line;
      for (const [alias, { sense }] of renames) {
        updated = updated.replace(new RegExp(`\\b${alias}\\b`, 'g'), sense);
      }
      return updated;
    })
    .join('\n');

  return {
    changed: next !== source,
    next,
    remaining: keptGlyphs,
    renames,
    collisions: [...collisions].map(([alias]) => alias),
  };
}

const files = all
  ? [...baseline]
  : targets.map(target => {
      const full = resolve(ROOT, target);
      return relOf(full);
    });

let migratedFiles = 0;
let migratedGlyphs = 0;
const unresolved = [];

for (const rel of files) {
  const full = resolve(ROOT, rel);
  const source = readFileSync(full, 'utf8');
  const result = migrateSource(rel, source);

  if (!result) {
    console.log(`${rel}: нет импорта lucide-react — файл уже на реестре?`);
    continue;
  }
  if (result.remaining.length > 0) unresolved.push({ rel, glyphs: result.remaining });
  if (result.note) console.log(`${rel}: ${result.note}`);

  if (!result.changed) {
    const glyphs = [...result.renames.values()].map(item => `${item.glyph} → ${item.sense}`);
    console.log(
      `${rel}: ${glyphs.length > 0 ? glyphs.join(', ') + ' (без записи)' : 'переносить нечего'}`
    );
    continue;
  }

  const glyphs = [...result.renames.values()].map(item => `${item.glyph} → ${item.sense}`);
  console.log(`${rel}: ${glyphs.join(', ')}${write ? '' : '  [план, добавьте --write]'}`);
  if (write) {
    writeFileSync(full, result.next, 'utf8');
    baseline.delete(rel);
    migratedFiles += 1;
    migratedGlyphs += result.renames.size;
  }
}

if (write && migratedFiles > 0) {
  // Список долга только сокращается: переведённый файл из него уходит.
  baselineSource.files = [...baseline].sort();
  writeFileSync(BASELINE_FILE, JSON.stringify(baselineSource, null, 2) + '\n', 'utf8');
  console.log(
    `\nПереведено файлов: ${migratedFiles}, смыслов: ${migratedGlyphs}. Долг миграции: ${baseline.size}.`
  );
}

if (unresolved.length > 0) {
  console.log('\nБез смысла в реестре (остаются в lucide-react, нужно решение):');
  for (const item of unresolved) console.log(`  ${item.rel}: ${[...new Set(item.glyphs)].join(', ')}`);
}
