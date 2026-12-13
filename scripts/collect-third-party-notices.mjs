#!/usr/bin/env node
/**
 * Сборка `THIRD_PARTY_NOTICES.md`.
 *
 * Уведомления о третьих сторонах не пишутся руками: список прямых
 * runtime-зависимостей берётся из `package.json`, лицензия — из
 * `node_modules/<пакет>/package.json`, а полный текст — из `LICENSE*`-файла
 * пакета. Один и тот же текст, найденный у нескольких пакетов, печатается
 * один раз (дедуп по содержимому).
 *
 * Что скрипт **не** перезаписывает: всё от маркера `MANUAL:NOTICES-START`.
 * Там живут разделы, которых нет в `node_modules`: текст SIL OFL (шрифты
 * Inter и Literata распространяются вместе с бандлом) и политика образцов
 * каталога. Их правит человек.
 *
 * Запуск: `npm run notices:collect`. Нужен установленный `node_modules` —
 * без него скрипт честно падает, а не пишет «уведомления из воздуха».
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = path.join(ROOT, 'THIRD_PARTY_NOTICES.md');
const PACKAGE_JSON = path.join(ROOT, 'package.json');
const MANUAL_MARKER = 'MANUAL:NOTICES-START';

const pkg = JSON.parse(readFileSync(PACKAGE_JSON, 'utf8'));
const dependencies = Object.keys(pkg.dependencies || {}).sort();

if (!existsSync(path.join(ROOT, 'node_modules'))) {
  console.error('node_modules не найден: уведомления не из чего собирать. Запустите npm install.');
  process.exit(1);
}

/** Лицензия пакета: поле `license` (или `licenses`), иначе «см. текст ниже». */
function licenseOf(meta) {
  if (typeof meta.license === 'string') return meta.license;
  if (meta.license && typeof meta.license === 'object') return meta.license.type || 'SEE LICENSE';
  if (Array.isArray(meta.licenses)) return meta.licenses.map(item => item.type).join(' OR ');
  return 'SEE LICENSE';
}

/** Файлы с текстом лицензии внутри пакета (LICENSE, LICENCE, COPYING, NOTICE). */
function licenseFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(name => /^(licen[cs]e|copying|notice)/i.test(name))
    .filter(name => !name.endsWith('.md') || name.length < 24)
    .sort();
}

const rows = [];
/** Текст лицензии → какие пакеты на него ссылаются. */
const texts = new Map();

for (const name of dependencies) {
  const dir = path.join(ROOT, 'node_modules', name);
  if (!existsSync(path.join(dir, 'package.json'))) {
    rows.push({ name, version: '—', license: 'НЕ УСТАНОВЛЕН' });
    continue;
  }
  const meta = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  rows.push({ name, version: meta.version || '—', license: licenseOf(meta) });
  for (const file of licenseFiles(dir)) {
    const text = readFileSync(path.join(dir, file), 'utf8').trim();
    // Очень короткие файлы — не тексты лицензий (например, `LICENSE.badges`).
    if (text.length < 200) continue;
    const key = createHash('sha1').update(text).digest('hex');
    if (!texts.has(key)) texts.set(key, { text, packages: [] });
    texts.get(key).packages.push(name);
  }
}

const table = [
  '| Пакет | Версия | Лицензия |',
  '|---|---|---|',
  ...rows.map(row => `| \`${row.name}\` | ${row.version} | ${row.license} |`),
].join('\n');

const collected = [...texts.values()]
  .map(({ text, packages }) => `### Лицензия пакетов: ${packages.join(', ')}\n\n\`\`\`\n${text}\n\`\`\``)
  .join('\n\n');

const previous = existsSync(OUTPUT) ? readFileSync(OUTPUT, 'utf8') : '';
const markerAt = previous.indexOf(MANUAL_MARKER);
const manual = markerAt === -1 ? '' : previous.slice(previous.lastIndexOf('<!--', markerAt));

const header = `# Третьи стороны: лицензии зависимостей, шрифтов и данных

«Орихалк Логос» распространяется под Apache-2.0 (см. \`LICENSE\`, \`NOTICE\`).
Этот файл перечисляет сторонние компоненты, которые попадают в сборку, и
полные тексты их лицензий. Собран скриптом
\`scripts/collect-third-party-notices.mjs\` (\`npm run notices:collect\`).

Инструменты разработки (TypeScript, ESLint, Vite, Vitest, Playwright,
PostCSS/Tailwind) в бандл не входят и здесь не перечислены: они не
распространяются вместе с приложением.

## Прямые зависимости в сборке

${table}

`;

writeFileSync(OUTPUT, `${header}## Полные тексты лицензий\n\n${collected}\n\n${manual}`, 'utf8');

console.log(
  `Уведомления собраны: ${rows.length} прямых зависимостей, ${texts.size} уникальных текстов лицензий.`
);
if (manual) {
  console.log('Ручные разделы сохранены (маркер MANUAL:NOTICES-START).');
} else {
  console.log('Внимание: ручной раздел не найден — добавьте его заново из истории git.');
}
