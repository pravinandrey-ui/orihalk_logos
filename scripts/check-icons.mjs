#!/usr/bin/env node
/**
 * Страж иконок: два контура одной темы.
 *
 * 1. **Реестр смыслов интерфейса** — три проверки правила «один смысл, одно место».
 *    - **Импорт.** `import … from 'lucide-react'` разрешён только файлам-владельцам
 *      реестра (`OWNER_FILES`) и тем, что уже в долге
 *      (`scripts/icon-migration-baseline.json`). Список долга **только
 *      сокращается**: новый файл в нём появиться не может, а перевели файл на
 *      `components/icons/semantics` — уберите строку. Типовые импорты
 *      (`import type { LucideIcon }`) разрешены: это тип, а не глиф.
 *    - **Один глиф — один смысл в файле.** Если файл тянет из реестра две разные
 *      константы, а они указывают на один глиф, читатель видит одну иконку у двух
 *      разных вещей.
 *    - **Глиф не повторяется в файле** (приближение правила «в блоке — не больше
 *      одного глифа одного смысла»): больше одного раза — только с маркером
 *      `icon-allow: причина` в строке или `icon-allow-file: причина` в файле.
 *
 * 2. **Ресурсы установки приложения** — то, что видит ОС у установленной
 *    программы: PNG-набор веб-иконок, `favicon.ico`, Windows `icon.ico` с
 *    набором размеров, macOS `icon.icns`, Linux `icons/NxN.png`, ссылки
 *    `electron-builder.yml` на нативные файлы и явная иконка окна/AppUserModelId
 *    в `desktop/main.ts`. Проверяются сигнатуры форматов, реальные размеры PNG
 *    и полнота наборов: один `icon-512.png` для всех платформ не пройдёт.
 *
 * Использование:
 *   npm run lint:icons            # проверка
 *   node scripts/check-icons.mjs --list   # только список правил
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, relative, resolve, sep } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SRC = resolve(ROOT, 'src');
const PUBLIC = resolve(ROOT, 'public');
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
  {
    id: 'app-icon-missing',
    hint: 'нет обязательного файла иконки приложения/установки',
  },
  {
    id: 'app-icon-format',
    hint: 'иконка повреждена, неверный формат или не хватает размеров (ICO/ICNS/PNG)',
  },
  {
    id: 'app-icon-config',
    hint: 'electron-builder.yml должен ссылаться на нативные ico/icns/каталог PNG-набора',
  },
  {
    id: 'app-icon-window',
    hint: 'desktop/main.ts должен задавать иконку окна и AppUserModelId для Windows',
  },
];

/** Обязательные растровые иконки веб-части и их размеры. */
const WEB_ICONS = [
  { file: 'public/icon-144.png', size: 144 },
  { file: 'public/icon-192.png', size: 192 },
  { file: 'public/icon-256.png', size: 256 },
  { file: 'public/icon-384.png', size: 384 },
  { file: 'public/icon-512.png', size: 512 },
  { file: 'public/icon-maskable-192.png', size: 192 },
  { file: 'public/icon-maskable-512.png', size: 512 },
  { file: 'public/apple-touch-icon.png', size: 180 },
];

const REQUIRED_FAVICON_SIZES = [16, 32, 48, 256];
const REQUIRED_WINDOWS_ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const REQUIRED_MACOS_ICNS_SIZES = [16, 32, 64, 128, 256, 512, 1024];
const REQUIRED_LINUX_ICON_SIZES = [16, 24, 32, 48, 64, 128, 256, 512];

/** Карта PNG-чанков ICNS → ожидаемый размер стороны. */
const ICNS_PNG_TYPES = new Map([
  ['icp4', 16],
  ['icp5', 32],
  ['icp6', 64],
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024],
  ['ic11', 32],
  ['ic12', 64],
  ['ic13', 256],
  ['ic14', 512],
]);

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Размер PNG из IHDR или `null`, если это не PNG. */
export function readPngSize(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) return null;
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  if (buffer.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** Разбор ICO: проверяет каталог, границы записей и размеры встроенных PNG/BMP. */
export function parseIco(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 6) return { ok: false, error: 'файл короче заголовка ICO' };
  if (buffer.readUInt16LE(0) !== 0 || buffer.readUInt16LE(2) !== 1) {
    return { ok: false, error: 'неверная сигнатура ICO (ожидались reserved=0, type=1)' };
  }
  const count = buffer.readUInt16LE(4);
  if (count === 0) return { ok: false, error: 'в ICO нет изображений' };
  const directoryEnd = 6 + count * 16;
  if (directoryEnd > buffer.length) return { ok: false, error: 'каталог ICO обрезан' };
  const sizes = [];
  for (let index = 0; index < count; index += 1) {
    const at = 6 + index * 16;
    const width = buffer[at] || 256;
    const height = buffer[at + 1] || 256;
    const bytes = buffer.readUInt32LE(at + 8);
    const offset = buffer.readUInt32LE(at + 12);
    if (bytes === 0 || offset < directoryEnd || offset + bytes > buffer.length) {
      return { ok: false, error: `запись ICO ${width}x${height} выходит за границы файла` };
    }
    const image = buffer.subarray(offset, offset + bytes);
    if (image.subarray(0, 8).equals(PNG_SIGNATURE)) {
      const png = readPngSize(image);
      if (!png) return { ok: false, error: `запись ICO ${width}x${height} с битым PNG` };
      if (png.width !== width || png.height !== height) {
        return {
          ok: false,
          error: `каталог ICO ${width}x${height} не совпадает с PNG ${png.width}x${png.height}`,
        };
      }
    } else if (!(image.length >= 40 && image.readUInt32LE(0) === 40)) {
      return { ok: false, error: `запись ICO ${width}x${height} не PNG и не BMP` };
    }
    sizes.push(width);
  }
  return { ok: true, sizes: [...new Set(sizes)].sort((a, b) => a - b) };
}

/** Разбор ICNS: проверяет контейнер и PNG-чанки с их реальными размерами. */
export function parseIcns(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return { ok: false, error: 'файл короче заголовка ICNS' };
  if (buffer.toString('ascii', 0, 4) !== 'icns') {
    return { ok: false, error: 'неверная сигнатура ICNS' };
  }
  const total = buffer.readUInt32BE(4);
  if (total !== buffer.length) {
    return { ok: false, error: `длина ICNS в заголовке ${total} не совпадает с файлом ${buffer.length}` };
  }
  const sizes = [];
  let offset = 8;
  let chunks = 0;
  while (offset < total) {
    if (offset + 8 > total) return { ok: false, error: 'заголовок чанка ICNS обрезан' };
    const type = buffer.toString('ascii', offset, offset + 4);
    const length = buffer.readUInt32BE(offset + 4);
    if (length < 8 || offset + length > total) {
      return { ok: false, error: `чанк ICNS ${type} имеет неверную длину ${length}` };
    }
    const data = buffer.subarray(offset + 8, offset + length);
    const expected = ICNS_PNG_TYPES.get(type);
    if (expected !== undefined) {
      const png = readPngSize(data);
      if (!png) return { ok: false, error: `чанк ICNS ${type} не содержит PNG` };
      if (png.width !== expected || png.height !== expected) {
        return {
          ok: false,
          error: `чанк ICNS ${type} должен быть ${expected}x${expected}, а внутри ${png.width}x${png.height}`,
        };
      }
      sizes.push(expected);
    }
    chunks += 1;
    offset += length;
  }
  if (chunks === 0) return { ok: false, error: 'в ICNS нет чанков' };
  return { ok: true, sizes: [...new Set(sizes)].sort((a, b) => a - b) };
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

/** Проверка реестра смыслов интерфейса (правила 1–3). */
export function checkIconRegistry() {
  const baseline = new Set(readJson(BASELINE_FILE).files ?? []);
  const senses = new Map([
    ...readRegistry('src/components/icons/semantics.ts'),
    ...readRegistry('src/components/icons/uiGlyphs.ts'),
  ]);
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

  return { violations, checked, migrated, baselineNote: baseline.size > 0 ? ` Долг миграции: ${baseline.size} файлов.` : '' };
}

/** Верхнеуровневый блок YAML (`key:` и строки с большим отступом). */
function yamlSection(text, key) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex(line => new RegExp(`^${key}:\\s*(?:#.*)?$`).test(line));
  if (start < 0) return null;
  const block = [lines[start]];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) {
      block.push(line);
      continue;
    }
    if (!/^\s/.test(line)) break;
    block.push(line);
  }
  return block.join('\n');
}

function yamlChild(block, key) {
  if (!block) return null;
  const match = block.match(new RegExp(`^[ ]{2}${key}:\\s*([^#\\r\\n]*)`, 'm'));
  if (!match) return null;
  return match[1].trim().replace(/^['"]|['"]$/g, '');
}

/** Проверка файлов-иконок и конфигурации установки (правила 4–7). */
export function checkAppIconAssets() {
  const violations = [];
  let checkedFiles = 0;
  const report = (file, rule, snippet) => {
    const meta = RULES.find(item => item.id === rule);
    violations.push({ file, line: 1, rule, hint: meta?.hint ?? rule, snippet });
  };

  const checkPng = (rel, expectedSize) => {
    checkedFiles += 1;
    const full = resolve(ROOT, rel);
    if (!existsSync(full)) {
      report(rel, 'app-icon-missing', 'файл не найден');
      return;
    }
    const png = readPngSize(readFileSync(full));
    if (!png) {
      report(rel, 'app-icon-format', 'не PNG или повреждён IHDR');
      return;
    }
    if (png.width !== expectedSize || png.height !== expectedSize) {
      report(rel, 'app-icon-format', `ожидался ${expectedSize}x${expectedSize}, фактически ${png.width}x${png.height}`);
    }
  };

  for (const icon of WEB_ICONS) checkPng(icon.file, icon.size);

  const faviconSvg = resolve(PUBLIC, 'favicon.svg');
  checkedFiles += 1;
  if (!existsSync(faviconSvg)) report('public/favicon.svg', 'app-icon-missing', 'файл не найден');
  else if (!/<svg[\s>]/.test(readFileSync(faviconSvg, 'utf8'))) {
    report('public/favicon.svg', 'app-icon-format', 'не SVG-разметка');
  }

  const checkIco = (rel, requiredSizes) => {
    checkedFiles += 1;
    const full = resolve(ROOT, rel);
    if (!existsSync(full)) {
      report(rel, 'app-icon-missing', 'файл не найден');
      return;
    }
    const parsed = parseIco(readFileSync(full));
    if (!parsed.ok) {
      report(rel, 'app-icon-format', parsed.error);
      return;
    }
    const missing = requiredSizes.filter(size => !parsed.sizes.includes(size));
    if (missing.length > 0) {
      report(rel, 'app-icon-format', `нет размеров: ${missing.join(', ')} (есть: ${parsed.sizes.join(', ')})`);
    }
  };

  checkIco('public/favicon.ico', REQUIRED_FAVICON_SIZES);
  checkIco('public/icon.ico', REQUIRED_WINDOWS_ICO_SIZES);

  checkedFiles += 1;
  const icnsPath = resolve(PUBLIC, 'icon.icns');
  if (!existsSync(icnsPath)) {
    report('public/icon.icns', 'app-icon-missing', 'файл не найден');
  } else {
    const parsed = parseIcns(readFileSync(icnsPath));
    if (!parsed.ok) {
      report('public/icon.icns', 'app-icon-format', parsed.error);
    } else {
      const missing = REQUIRED_MACOS_ICNS_SIZES.filter(size => !parsed.sizes.includes(size));
      if (missing.length > 0) {
        report('public/icon.icns', 'app-icon-format', `нет размеров: ${missing.join(', ')} (есть: ${parsed.sizes.join(', ')})`);
      }
    }
  }

  for (const size of REQUIRED_LINUX_ICON_SIZES) {
    checkPng(`public/icons/${size}x${size}.png`, size);
  }

  // Конфигурация electron-builder.
  const builderPath = resolve(ROOT, 'electron-builder.yml');
  const builderText = existsSync(builderPath) ? readFileSync(builderPath, 'utf8') : '';
  if (!builderText) {
    report('electron-builder.yml', 'app-icon-missing', 'файл не найден');
  } else {
    checkedFiles += 1;
    const directories = yamlSection(builderText, 'directories');
    const buildResources = yamlChild(directories, 'buildResources');
    if (buildResources !== 'public') {
      report('electron-builder.yml', 'app-icon-config', `directories.buildResources = ${buildResources ?? '—'}, ожидалось public`);
    }
    const expectations = [
      ['win.icon', yamlChild(yamlSection(builderText, 'win'), 'icon'), 'icon.ico'],
      ['mac.icon', yamlChild(yamlSection(builderText, 'mac'), 'icon'), 'icon.icns'],
      ['linux.icon', yamlChild(yamlSection(builderText, 'linux'), 'icon'), 'icons'],
      ['nsis.installerIcon', yamlChild(yamlSection(builderText, 'nsis'), 'installerIcon'), 'icon.ico'],
      ['nsis.uninstallerIcon', yamlChild(yamlSection(builderText, 'nsis'), 'uninstallerIcon'), 'icon.ico'],
      ['nsis.installerHeaderIcon', yamlChild(yamlSection(builderText, 'nsis'), 'installerHeaderIcon'), 'icon.ico'],
    ];
    for (const [label, actual, expected] of expectations) {
      if (actual !== expected) {
        report('electron-builder.yml', 'app-icon-config', `${label} = ${actual ?? '—'}, ожидалось ${expected}`);
      }
    }
    for (const [from, to] of [
      ['public/icon.ico', 'icons/icon.ico'],
      ['public/icon.icns', 'icons/icon.icns'],
      ['public/icon-512.png', 'icons/icon-512.png'],
    ]) {
      const pattern = new RegExp(`from:\\s*${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\n\\s*to:\\s*${to.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
      if (!pattern.test(builderText)) {
        report('electron-builder.yml', 'app-icon-config', `extraResources не копирует ${from} → ${to}`);
      }
    }
    const appId = builderText.match(/^appId:\s*([^\s#]+)/m)?.[1];
    const identityPath = resolve(ROOT, 'desktop/appIdentity.ts');
    const identitySource = existsSync(identityPath) ? readFileSync(identityPath, 'utf8') : '';
    const identityAppId = identitySource.match(/export const APP_ID = '([^']+)'/)?.[1];
    if (!identityAppId) {
      report('desktop/appIdentity.ts', 'app-icon-window', 'не найден APP_ID');
    } else if (appId !== identityAppId) {
      report('desktop/appIdentity.ts', 'app-icon-window', `APP_ID=${identityAppId} не совпадает с appId=${appId ?? '—'}`);
    }
  }

  const mainPath = resolve(ROOT, 'desktop/main.ts');
  checkedFiles += 1;
  const mainSource = existsSync(mainPath) ? readFileSync(mainPath, 'utf8') : '';
  if (!mainSource) {
    report('desktop/main.ts', 'app-icon-missing', 'файл не найден');
  } else {
    if (!/resolveWindowIconPath\s*\(/.test(mainSource) || !/\{\s*icon(?:\s*:\s*icon)?\s*\}/.test(mainSource)) {
      report('desktop/main.ts', 'app-icon-window', 'BrowserWindow не получает icon из resolveWindowIconPath');
    }
    if (!/setAppUserModelId\s*\(\s*APP_ID\s*\)/.test(mainSource)) {
      report('desktop/main.ts', 'app-icon-window', 'не вызывается app.setAppUserModelId(APP_ID)');
    }
  }

  return { violations, checkedFiles };
}

function run() {
  if (process.argv.includes('--list')) {
    console.log('Правила реестра иконок:');
    for (const rule of RULES.slice(0, 3)) console.log(`  • ${rule.id}: ${rule.hint}`);
    console.log('Ресурсы установки приложения:');
    for (const rule of RULES.slice(3)) console.log(`  • ${rule.id}: ${rule.hint}`);
    return;
  }

  const registry = checkIconRegistry();
  const assets = checkAppIconAssets();
  const violations = [...registry.violations, ...assets.violations];
  const baselineNote = registry.baselineNote;

  if (violations.length === 0) {
    console.log(
      `Иконки: нарушений нет (реестр: файлов ${registry.checked}, на реестре ${registry.migrated}; ` +
        `ресурсы установки: файлов ${assets.checkedFiles}).${baselineNote}`
    );
    return;
  }

  console.error(`Иконки: найдено нарушений — ${violations.length}${baselineNote}\n`);
  for (const v of violations) {
    console.error(`${v.file}:${v.line}  [${v.rule}]  ${v.hint}`);
    console.error(`    ${v.snippet}`);
  }
  console.error(
    '\nГлифы берутся из `components/icons/semantics`; если повтор осознанный, ' +
      'поставьте `icon-allow: <причина>` в строке или `icon-allow-file: <причина>` в шапке файла. ' +
      'Иконки установки: `public/icon.ico`, `public/icon.icns`, `public/icons/NxN.png` и нативные ссылки в `electron-builder.yml`.'
  );
  process.exit(1);
}

const invokedDirectly = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) run();
