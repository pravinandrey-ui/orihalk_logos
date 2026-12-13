#!/usr/bin/env node
/**
 * Страж реестра иконок: три проверки одного правила — «один смысл, одно место».
 *
 * 1. **Импорт.** `import … from 'lucide-react'` разрешён только файлам-владельцам
 *    реестра (`OWNER_FILES`) и тем, что уже в долге
 *    (`scripts/icon-migration-baseline.json`). Список долга **только
 *    сокращается**: новый файл в нём появиться не может, а перевели файл на
 *    `components/icons/semantics` — уберите строку. Типовые импорты
 *    (`import type { LucideIcon }`) разрешены: это тип, а не глиф.
 * 2. **Один глиф — один смысл в файле.** Если файл тянет из реестра две разные
 *    константы, а они указывают на один глиф, читатель видит одну иконку у двух
 *    разных вещей.
 * 3. **Глиф не повторяется в файле** (приближение правила «в блоке — не больше
 *    одного глифа одного смысла»): больше одного раза — только с маркером
 *    `icon-allow: причина` в строке или `icon-allow-file: причина` в файле.
 *    Списки и таблицы, где глиф законно стоит в каждой строке, живут с файловым
 *    маркером — это видимая запись решения, а не тихое исключение.
 *
 * Использование:
 *   npm run lint:icons            # проверка
 *   node scripts/check-icons.mjs --list   # только список правил
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve, sep } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SRC = resolve(ROOT, 'src');
const REGISTRY = 'src/components/icons/semantics';
const BASELINE_FILE = resolve(HERE, 'icon-migration-baseline.json');
const EXTENSIONS = new Set(['.ts', '.tsx']);

/** Файлы-владельцы реестра: только они видят `lucide-react` напрямую. */
const OWNER_FILES = new Set([
  'src/components/icons/semantics.ts',
  'src/components/icons/uiGlyphs.ts',
  'src/components/agents-config/agentIcons.ts',
  'src/components/workspace/stageIcons.ts',
  'src/components/workspace/serviceAgentIcons.ts',
  'src/components/workspace/context/sectionIcons.ts',
  'src/types/pipeline.ts',
  'src/components/agents-config/library/presets/presetRows.ts',
  // Карта «статус сущности → глиф» — такая же карта смыслов, как `agentIcons`
  // и `sectionIcons`, только ключи у неё доменные (`deceased`, `destroyed`).
  // Вынесена из `bibleEntityBlocks.tsx` ради Fast Refresh: компонентный модуль
  // не может экспортировать объект-реестр.
  'src/components/bible/entityStatusBadges.ts',
]);

const RULES = [
  {
    id: 'lucide-import',
    hint: 'глифы берутся из components/icons/semantics, а не из lucide-react',
  },
  {
    id: 'glyph-one-meaning',
    hint: 'две константы реестра в одном файле не могут указывать на один глиф',
  },
  {
    id: 'glyph-repeat',
    hint: 'один глиф дважды в файле → `icon-allow: причина` или `icon-allow-file: причина`',
  },
];

if (process.argv.includes('--list')) {
  console.log('Правила реестра иконок:');
  for (const rule of RULES) console.log(`  • ${rule.id}: ${rule.hint}`);
  process.exit(0);
}

/** Рекурсивный обход `src` без зависимостей. */
function walk(dir) {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      found.push(...walk(full));
      continue;
    }
    const dot = entry.lastIndexOf('.');
    if (dot > 0 && EXTENSIONS.has(entry.slice(dot))) found.push(full);
  }
  return found;
}

/** JSON-файл рядом со скриптом. */
function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * Исходник без комментариев и импортов: остаются только употребления в разметке.
 * Импорт многострочный, поэтому вырезается выражением, а не по строкам.
 */
function stripCommentsAndImports(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/^import[\s\S]*?from\s*'[^']*';/gm, '')
    .replace(/^import\s+'[^']*';/gm, '');
}

const baseline = new Set(readJson(BASELINE_FILE).files ?? []);

/**
 * Карта «смысл → глиф» из файлов реестра: строки вида `export const NAME = Glyph;`
 * или `export const NAME = Glyph` (в объектной карте — `NAME,`).
 * Глиф — значение после `=`; карта собирается по обеим формам.
 */
function readRegistry(file) {
  const source = readFileSync(resolve(ROOT, file), 'utf8');
  const map = new Map();
  for (const match of source.matchAll(/export const ([A-Z][A-Z0-9_]*) = ([A-Za-z0-9_]+);/g)) {
    map.set(match[1], match[2]);
  }
  return map;
}

const senses = new Map([...readRegistry('src/components/icons/semantics.ts'), ...readRegistry('src/components/icons/uiGlyphs.ts')]);

const violations = [];
let checked = 0;
let migrated = 0;

for (const file of walk(SRC)) {
  const rel = relative(ROOT, file).split(sep).join('/');
  const source = readFileSync(file, 'utf8');
  const lines = source.split(/\r?\n/);
  checked += 1;

  // 1. Прямой импорт глифов.
  const lucideImportAt = lines.findIndex(
    line => /from\s+'lucide-react'/.test(line) && !/^\s*import\s+type\s/.test(line)
  );
  if (lucideImportAt >= 0 && !OWNER_FILES.has(rel) && !baseline.has(rel)) {
    violations.push({
      file: rel,
      line: lucideImportAt + 1,
      rule: 'lucide-import',
      hint: RULES[0].hint,
      snippet: lines[lucideImportAt].trim().slice(0, 120),
    });
  }

  // Файл-владелец реестра — это карта «смысл → глиф»: один и тот же глиф там
  // стоит у каждого ключа осознанно, поэтому правила 2–3 к нему не применяются
  // (уникальность самой карты держит `iconSemantics.test.ts`).
  if (OWNER_FILES.has(rel)) continue;

  // 2–3. Смыслы, пришедшие из реестра.
  const imported = [];
  for (const match of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*'([^']*icons\/semantics)';/g)) {
    for (const raw of match[1].split(',')) {
      const name = raw.trim().split(/\s+as\s+/)[0].trim();
      if (name && senses.has(name)) imported.push(name);
    }
  }
  if (imported.length === 0) continue;
  migrated += 1;

  const glyphOf = new Map();
  for (const name of imported) {
    const glyph = senses.get(name);
    const previous = glyphOf.get(glyph);
    if (previous && previous !== name) {
      violations.push({
        file: rel,
        line: 1,
        rule: 'glyph-one-meaning',
        hint: RULES[1].hint,
        snippet: `${previous} и ${name} → ${glyph}`,
      });
    }
    glyphOf.set(glyph, name);
  }

  const fileAllowed = source.includes('icon-allow-file:');
  // Считаем **употребления в разметке**, а не упоминания: импорты и комментарии
  // вырезаются, иначе `PANEL_RIGHT` в списке импорта и в объяснении рядом
  // выглядел бы повторным использованием глифа.
  const code = stripCommentsAndImports(source).split(/\r?\n/);
  const uses = new Map();
  code.forEach(line => {
    for (const [glyph, name] of glyphOf) {
      const hits = line.match(new RegExp(`\\b${name}\\b`, 'g'));
      if (!hits) continue;
      if (line.includes('icon-allow:')) continue;
      uses.set(glyph, (uses.get(glyph) ?? 0) + hits.length);
    }
  });
  if (fileAllowed) continue;
  for (const [glyph, count] of uses) {
    if (count < 2) continue;
    violations.push({
      file: rel,
      line: 1,
      rule: 'glyph-repeat',
      hint: RULES[2].hint,
      snippet: `${glyphOf.get(glyph)} (${glyph}) — ${count} раза`,
    });
  }
}

const baselineNote = baseline.size > 0 ? ` Долг миграции: ${baseline.size} файлов.` : '';

if (violations.length === 0) {
  console.log(
    `Реестр иконок: нарушений нет (проверено файлов: ${checked}, на реестре: ${migrated}).${baselineNote}`
  );
  process.exit(0);
}

console.error(`Реестр иконок: найдено нарушений — ${violations.length}${baselineNote}\n`);
for (const v of violations) {
  console.error(`${v.file}:${v.line}  [${v.rule}]  ${v.hint}`);
  console.error(`    ${v.snippet}`);
}
console.error(
  '\nГлифы берутся из `components/icons/semantics`; если повтор осознанный, ' +
    'поставьте `icon-allow: <причина>` в строке или `icon-allow-file: <причина>` в шапке файла.'
);
process.exit(1);
