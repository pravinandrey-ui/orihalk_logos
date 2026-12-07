#!/usr/bin/env node
/**
 * Страж дизайн-системы: запрещает «случайные» значения в Tailwind-классах.
 *
 * Проверяет `src/**\/*.{ts,tsx,css}` и падает, если в разметке появились:
 * - палитровые цвета вместо семантических токенов (`slate-500`, `red-200`, …);
 * - произвольные размеры шрифта (`text-[13px]`) и произвольные цвета (`bg-[#fff]`);
 * - градиентные фоны (`bg-gradient-*`) — фон должен быть плоским;
 * - тени вне двух разрешённых уровней (`shadow-sm`, `shadow-lg`);
 * - произвольные размеры иконок (`h-[18px]`, `w-[18px]`);
 * - заливку на hover без парного текста (`text-primary` + `hover:bg-primary/90`
 *   без `hover:text-primary-foreground`) — иначе текст сливается с фоном;
 * - сплошную заливку `bg-primary` в состоянии выбора (тернарник/`&&`) — фон
 *   выбранной строки это `zinc-50` + акцент (`ui/selection.ts`);
 * - фиолетовую заливку выбора (`bg-primary/5` + `border-primary/`) — доктрина:
 *   нейтральная поверхность плюс акцентная полоса/рамка;
 * - ручную полосу табов (`bg-zinc-100 p-1`) — только `ui/segmented-control.tsx`;
 * - «чёрную» кнопку (`bg-zinc-900` + `text-white` в условии) — варианты `Button`.
 *
 * Исключение делается на одну строку — комментарием `design-allow` с причиной:
 *   // design-allow: сторонний виджет, значения приходят из пропсов
 *
 * Использование:
 *   npm run lint:design            # проверка
 *   node scripts/check-design-tokens.mjs --list   # только список правил
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve, sep } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SRC = resolve(ROOT, 'src');
const EXTENSIONS = new Set(['.ts', '.tsx', '.css']);
const ALLOW_MARKER = 'design-allow';

/** Токены, которые разрешены вместо палитры. */
const RULES = [
  {
    id: 'palette',
    // slate/gray/blue/… вместо zinc (нейтрали) и semantic-токенов.
    // zinc намеренно разрешён: это поверхностная палитра приложения.
    pattern: /\b(?:slate|gray|blue|indigo|violet|purple|emerald|teal|cyan|lime|fuchsia|pink|rose|orange|green|red|yellow)-\d{2,3}\b/,
    hint: 'палитровый цвет → используйте zinc или semantic-токен (primary/success/warning/danger/info)',
  },
  {
    id: 'font-size',
    pattern: /\btext-\[\d+(?:\.\d+)?px\]/,
    hint: 'произвольный кегль → шкала text-2xs / text-xs / text-sm / text-base',
  },
  {
    id: 'raw-color',
    pattern: /\b(?:bg|text|border|fill|stroke|from|via|to)-\[#[0-9a-fA-F]{3,8}\]/,
    hint: 'произвольный цвет → hsl(var(--…)) через семантический токен',
  },
  {
    id: 'gradient',
    pattern: /\bbg-gradient-|\bbg-\[(?:linear|radial|conic)-gradient/,
    hint: 'градиентный фон → плоская поверхность (bg-white / bg-zinc-900 / bg-primary)',
  },
  {
    id: 'shadow',
    /**
     * `2xs` — та же дыра, что была у полосы табов: `shadow-2xs` жил в
     * `TextProposalDialog` и страж его не видел, потому что правило знало только
     * список «почти как sm». Уровней два, всё остальное — нарушение.
     */
    pattern: /\bshadow-(?:2xs|xs|md|xl|2xl|inner)\b/,
    hint: 'два уровня elevation: shadow-sm (карточки) и shadow-lg (поповеры, диалоги)',
  },
  {
    id: 'icon-size',
    pattern: /\b[hw]-\[1\dpx\]/,
    hint: 'иконки только 14/16/20px → h-3.5 / h-4 / h-5',
  },
  {
    id: 'hover-fill',
    /**
     * Условное правило: плотная заливка на hover (без прозрачности или от /50)
     * требует парного `*-foreground`, иначе текст остаётся цвета токена и
     * сливается с фоном. Полупрозрачные подложки (/5…/25) не считаются —
     * на них цветной текст читается.
     */
    test: line => {
      // `(?![\w/-])` не даёт принять полупрозрачную подложку (/10, /25) за
      // плотную заливку: без этого `/25` читалось бы как `hover:bg-primary`.
      const fill = /\bhover:bg-(primary|success|warning|danger|info)(?:\/(?:[5-9]\d|100))?(?![\w/-])/g;
      let match;
      while ((match = fill.exec(line)) !== null) {
        const token = match[1];
        if (!new RegExp(`\\btext-${token}(?![\\w-])`).test(line)) continue;
        if (new RegExp(`hover:text-${token}-foreground`).test(line)) continue;
        return `заливка hover:bg-${token} при тексте text-${token} → добавьте hover:text-${token}-foreground`;
      }
      return null;
    },
    hint: 'заливка на hover ⇒ текст меняется на парный *-foreground',
  },
  {
    id: 'white-on-token-fill',
    /**
     * Белый текст на цветной заливке токена.
     *
     * В тёмной теме `--warning` — 64% светлоты, `--success` — 56%, `--primary` —
     * 65%: белый текст на них не читается. Пара «заливка + текст» объявлена
     * токенами (`*-foreground`), и правило держит её в одной строке — иначе
     * запрет обходится переносом строки, как и случилось со значком разделов.
     *
     * Полупрозрачные подложки (`bg-primary/10`) не считаются заливкой: на них
     * цветной текст читается.
     */
    test: line => {
      if (!/\bbg-(?:primary|success|warning|danger|info)(?![\w/-])/.test(line)) return null;
      if (!/\btext-white\b/.test(line)) return null;
      return 'белый текст на заливке токена → парный text-<token>-foreground';
    },
    hint: 'текст на заливке токена — только *-foreground: белый не читается в тёмной теме',
  },
  {
    id: 'solid-primary-state',
    /**
     * `primary` — цвет действия. Сплошная заливка внутри тернарника (`?`) или
     * `&&` — это почти всегда состояние **выбора**, а выбранный элемент у нас
     * нейтральный: `zinc-50` + акцентная полоса/рамка (`ui/selection.ts`,
     * `docs/DESIGN_SYSTEM.md` §4).
     *
     * Единственное исключение — статус текущего этапа в `PipelineStepper`: он
     * помечен строкой `design-allow` с причиной. Статичные плашки (без условия)
     * правило не трогает.
     */
    test: line => {
      if (!/\bbg-primary(?![-\w/])/.test(line)) return null;
      if (!/\btext-(?:white|primary-foreground)\b/.test(line)) return null;
      if (!/[?]|&&/.test(line)) return null;
      return 'сплошная заливка primary в состоянии выбора → selectableRowClass/selectableCardClass (zinc-50 + акцент)';
    },
    hint: 'primary — действие, а не фон выбранного элемента; статус этапа помечайте design-allow',
  },
  {
    id: 'primary-wash-state',
    /**
     * Старая доктрина выбора — фиолетовая заливка `bg-primary/5` с рамкой
     * `border-primary/…`. Именно её и читали как «тяжёлый фиолетовый», поэтому
     * выбор переехал на нейтральную поверхность. Условные строки (`?` / `&&`)
     * ловятся здесь; статичные информационные плашки правило не трогает.
     */
    test: line => {
      if (!/\bbg-primary\/5(?!\d)/.test(line)) return null;
      if (!/\bborder-primary\//.test(line)) return null;
      if (!/[?]|&&/.test(line)) return null;
      return 'заливка выбора primary/5 → bg-zinc-50 + акцентная полоса/рамка (ui/selection.ts)';
    },
    hint: 'выбранная строка — нейтральная поверхность zinc-50 плюс акцент',
  },
  {
    id: 'selection-dark-pair',
    /**
     * Нейтральная поверхность выбора `bg-zinc-50` в условии обязана иметь
     * тёмную пару: в тёмной теме «светлая» плашка выглядит как дыра. Пара —
     * `dark:bg-zinc-800/40` (см. `ui/selection.ts`).
     */
    test: line => {
      if (!/[?]|&&/.test(line)) return null;
      // Считаем только сам токен: `bg-zinc-50/70` — поверхность секции, а не выбор.
      const at = line.indexOf('bg-zinc-50');
      if (at < 0) return null;
      const next = line.slice(at + 'bg-zinc-50'.length, at + 'bg-zinc-50'.length + 1);
      if (/[\w/-]/.test(next)) return null;
      if (/dark:/.test(line)) return null;
      return 'условный bg-zinc-50 без dark-пары → SELECTED_SURFACE / selectableRowClass (ui/selection.ts)';
    },
    hint: 'у нейтральной поверхности выбора есть тёмная пара',
  },
  {
    id: 'selection-accent-outside-owner',
    /**
     * Акцентная полоса выбора (`border-l-4 border-l-primary`) — язык
     * `ui/selection.ts`. Собранная на месте, она разъезжается по толщине и
     * цвету с соседними списками, поэтому вне владельца допускается только
     * с `design-allow`.
     */
    test: line => {
      if (!line.includes('border-l-primary')) return null;
      if (!/[?]|&&/.test(line)) return null;
      return 'акцентная полоса выбора вне ui/selection.ts → navRowClass/selectableRowClass';
    },
    exclude: ['components/ui/selection.ts'],
    hint: 'полоса выбора — только из ui/selection.ts',
  },
  {
    id: 'manual-segment-strip',
    /**
     * Полоса табов, собранная руками из `<button>` с `bg-zinc-100 p-1`.
     * Единственный владелец такой разметки — `ui/segmented-control.tsx`; на
     * экранах нужен `SegmentedControl`, иначе семантика, `aria-pressed`,
     * счётчики и состояния снова разъедутся по файлам.
     *
     * Проверяются **токены**, а не соседство подстроки: раньше правило искало
     * `bg-zinc-100 p-1` подряд и пропускало полосу, где между ними стоял класс
     * `dark:bg-zinc-800`. Токен с префиксом состояния (`hover:bg-zinc-100`) —
     * это фон кнопки при наведении, а не поверхность полосы, поэтому не в счёт.
     */
    test: line => {
      const tokens = line.split(/[\s"'`{}()[\]]+/);
      const stripSurface = tokens.some(
        token => token === 'bg-zinc-100' || /^bg-zinc-100\/\d+$/.test(token)
      );
      if (!stripSurface) return null;
      if (!tokens.some(token => token === 'p-1')) return null;
      return 'ручная полоса табов → SegmentedControl из ui/segmented-control';
    },
    exclude: ['components/ui/segmented-control.tsx'],
    hint: 'ручная полоса табов → SegmentedControl из ui/segmented-control',
  },
  {
    id: 'black-button',
    /**
     * «Чёрная» кнопка `bg-zinc-900` + `text-white` в тернарнике — третий язык
     * рядом с `primary` и `outline`. Действие — `variant="default"`, второе —
     * `outline`, третье — `ghost`; цвет кнопки на месте не выбирается.
     */
    test: line => {
      if (!/\bbg-zinc-900\b/.test(line)) return null;
      if (!/\btext-white\b/.test(line)) return null;
      if (!/[?]|&&/.test(line)) return null;
      return 'чёрная кнопка → Button variant="default" | "outline" | "ghost"';
    },
    hint: 'цвет кнопки — вариант Button, а не класс на месте',
  },
];

if (process.argv.includes('--list')) {
  console.log('Правила дизайн-системы:');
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

const violations = [];
let checked = 0;

for (const file of walk(SRC)) {
  const rel = relative(ROOT, file).split(sep).join('/');
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  checked += 1;
  lines.forEach((line, index) => {
    if (line.includes(ALLOW_MARKER)) return;
    for (const rule of RULES) {
      // Файл-владелец правила (например, сам `SegmentedControl`) из проверки выпадает.
      if (rule.exclude && rule.exclude.some(part => rel.includes(part))) continue;
      // Условные правила (hover-fill) возвращают текст нарушения, простые — флаг.
      const violation = rule.test
        ? rule.test(line)
        : rule.pattern.test(line)
          ? rule.hint
          : null;
      if (!violation) continue;
      violations.push({
        file: rel,
        line: index + 1,
        rule: rule.id,
        hint: violation,
        snippet: line.trim().slice(0, 120),
      });
    }
  });
}

if (violations.length === 0) {
  console.log(`Дизайн-токены: нарушений нет (проверено файлов: ${checked}).`);
  process.exit(0);
}

console.error(`Дизайн-токены: найдено нарушений — ${violations.length}\n`);
for (const v of violations) {
  console.error(`${v.file}:${v.line}  [${v.rule}]  ${v.hint}`);
  console.error(`    ${v.snippet}`);
}
console.error(
  '\nЕсли исключение осознанное, поставьте в этой строке комментарий ' +
    '`design-allow: <причина>` — страж пропустит строку.'
);
process.exit(1);
