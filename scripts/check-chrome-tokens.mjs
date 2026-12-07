#!/usr/bin/env node
/**
 * Страж геометрии оболочки: ширины и высоты служебных строк и разделов живут в
 * двух модулях токенов, а не в разметке.
 *
 * Пара к `check-design-tokens.mjs`: тот отвечает за цвет/кегль/тень, этот — за
 * геометрию каркаса. Аудит (`docs/WORKSPACE_CHROME_AUDIT.md`) нашёл, что одни и
 * те же числа были записаны по месту в 4–6 файлах, и парные элементы
 * расходились: колонки 256/288 и 320/384, кнопки шапок 32 при чипсах 28, листы
 * панелей `85vw` и `88vw`.
 *
 * Владельцы значений:
 *   - `src/components/workspace/workspaceChrome.ts` — рабочая зона;
 *   - `src/components/layout/sectionChrome.ts` — страницы-разделы.
 *
 * Файлы в области проверки перечислены явно: правило «нет `w-72` в рабочей
 * зоне» не должно ловить ширину поповера меню, у которого своя роль.
 *
 * Комментарии не проверяются: пояснение «строка ровно `h-12`» — это текст, а не
 * геометрия. Страж читает только код (`//`, `*`, `/*` — пропуск строки).
 *
 * Исключение — на одну строку: комментарий `chrome-allow: <причина>`.
 *
 * Использование:
 *   npm run lint:chrome            # проверка
 *   node scripts/check-chrome-tokens.mjs --list
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const ALLOW_MARKER = 'chrome-allow';

/** Файлы, которые обязаны брать геометрию каркаса из токенов. */
const LAYOUT = ['src/pages/Index.tsx', 'src/components/layout/MobilePanels.tsx'];
const PANELS = [
  'src/components/workspace/ChapterTreeSidebar.tsx',
  'src/components/workspace/ChapterTreeRail.tsx',
  'src/components/workspace/ContextPanel.tsx',
  // Полоса значков правой области: ярус 36px у значков разделов, 28px у кнопки
  // сворачивания, 48px у шапки. Действий в полосе нет. Файл оболочки, значит под
  // правилами.
  'src/components/workspace/context/ChapterContextRail.tsx',
];
const DOCK = ['src/components/workspace/RunDock.tsx', 'src/components/workspace/RunSurfaces.tsx'];
const CORNER = ['src/components/workspace/ApiActivityOverlay.tsx'];
const SECTIONS = [
  'src/components/bible/BookBible.tsx',
  'src/components/projects/ProjectManager.tsx',
  'src/components/analytics/AnalyticsHeader.tsx',
  'src/components/agents-config/AgentManager.tsx',
  'src/pages/Settings.tsx',
];

const RULES = [
  {
    id: 'panel-column',
    files: LAYOUT,
    pattern: /\b(?:xl:)?w-(?:64|72|80|96)\b/,
    hint: 'ширина колонки панели → PANEL_COLUMN (288px у обеих) / PANEL_RAIL',
  },
  {
    id: 'sheet-width',
    files: LAYOUT,
    pattern: /\bw-\[8[0-9]vw\]|\bmax-w-(?:xs|sm)\b/,
    hint: 'ширина листа панели → SHEET_PANEL_WIDTH / SHEET_BOTTOM_HEIGHT',
  },
  {
    id: 'panel-header-button',
    files: PANELS,
    pattern: /\bh-8 w-8\b|\bh-9 w-9\b/,
    hint: 'кнопка шапки панели → PANEL_HEADER_BTN (28px, на тач 32px)',
  },
  {
    id: 'run-dock-row',
    files: DOCK,
    pattern: /\bh-12\b/,
    hint: 'высота полосы прогона → RUN_DOCK_ROW',
  },
  {
    id: 'floating-corner',
    files: CORNER,
    // Только вертикаль: ось столкновения — низ окна, где живут пилюля
    // форматирования, нижняя строка и футер панели. Горизонтальный отступ
    // (`right-4 sm:right-6`) — это поле от кромки, а не спорный угол.
    // `[^-]` отсекает анимационные утилиты (`slide-in-from-bottom-4`): они
    // двигают появление плашки, а не задают её место.
    pattern: /[^-]bottom-\d/,
    hint: 'низ плавающей плашки → ACTIVITY_CORNER_BOTTOM (кромка панели на lg, над пилюлей до lg)',
  },
  {
    id: 'section-width',
    files: SECTIONS,
    pattern: /\bmax-w-(?:6xl|7xl)\b|\bspace-y-(?:4|6)\b/,
    hint: 'ширина и ритм раздела → SECTION_CONTAINER / SECTION_STACK (sectionChrome)',
  },
];

if (process.argv.includes('--list')) {
  console.log('Правила геометрии оболочки:');
  for (const rule of RULES) console.log(`  • ${rule.id}: ${rule.hint}`);
  process.exit(0);
}

const violations = [];
let checked = 0;

for (const rule of RULES) {
  for (const rel of rule.files) {
    const absolute = resolve(ROOT, rel);
    let source;
    try {
      source = readFileSync(absolute, 'utf8');
    } catch {
      console.error(`Геометрия оболочки: файл из правила «${rule.id}» не найден — ${rel}`);
      process.exit(1);
    }
    checked += 1;
    source.split(/\r?\n/).forEach((line, index) => {
      if (line.includes(ALLOW_MARKER)) return;
      // Комментарий описывает геометрию словами — это не разметка.
      const text = line.trim();
      if (text.startsWith('//') || text.startsWith('*') || text.startsWith('/*')) return;
      if (!rule.pattern.test(line)) return;
      violations.push({
        file: rel,
        line: index + 1,
        rule: rule.id,
        hint: rule.hint,
        snippet: line.trim().slice(0, 120),
      });
    });
  }
}

if (violations.length === 0) {
  console.log(`Геометрия оболочки: нарушений нет (проверено файлов: ${checked}).`);
  process.exit(0);
}

console.error(`Геометрия оболочки: найдено нарушений — ${violations.length}\n`);
for (const v of violations) {
  console.error(`${v.file}:${v.line}  [${v.rule}]  ${v.hint}`);
  console.error(`    ${v.snippet}`);
}
console.error(
  '\nЕсли исключение осознанное, поставьте в этой строке комментарий ' +
    '`chrome-allow: <причина>` — страж пропустит строку.'
);
process.exit(1);
