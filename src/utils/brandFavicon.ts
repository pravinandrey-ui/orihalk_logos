/**
 * Иконка вкладки — **один статический файл**.
 *
 * Почему больше нет data-URI: раньше `hooks/useBrandFavicon.ts` при старте
 * перезаписывал `href` `<link rel="icon">` на процент-кодированный
 * `data:image/svg+xml,…`. Chrome такую подмену уже отрисованного `<link>`
 * перечитывает не всегда и показывает «битую» пиктограмму, а второй
 * `<link rel="icon" type="image/x-icon">` начинал с ней конкурировать. Теперь
 * единственный источник — `public/favicon.svg`: его собирает `npm run brand:svg`
 * из той же геометрии (`components/brand/snapshots.ts`), а совпадение с кодом
 * держит `brandSnapshots.test.ts`. Меняется только метка версии: `?v=4` — сброс
 * кэша иконки (без неё Chrome годами показывает прежний рисунок).
 *
 * Почему палитры остались здесь: их читают снимки (`components/brand/
 * snapshots.ts`), а обратное направление `components → utils` разрешено, тогда
 * как `utils → components` — нет. Так что палитра знака живёт тут, а сама
 * иконка вкладки — в файле.
 */

/** Идентификатор `<link>` в `index.html`: единственная точка объявления иконки. */
export const FAVICON_LINK_ID = 'brand-favicon';

/**
 * Адрес статической иконки вкладки. `index.html` обязан ссылаться на это же
 * значение — расхождение ловит `brandFavicon.test.ts`.
 */
export const STATIC_FAVICON = '/favicon.svg?v=5';

interface FaviconColors {
  /** Плашка: плотная подложка, чтобы знак читался на любой панели браузера. */
  plate: string;
  /** Рампа кольца `--logo-1 … --logo-6` (тёмный → светлый) готовыми цветами. */
  ramp: string[];
  /** Пара буквы `--logo-ink-1 … --logo-ink-3` (глубокий → светлый). */
  ink: [string, string, string];
  /** Просвет между лентами (`--logo-hi`). */
  hi: string;
}

/**
 * Тёмная палитра знака — триплеты Tailwind (`H S% L%`) ровно как в блоке
 * `.dark` в `globals.css`. Отдельная копия нужна потому, что SVG-файл не видит
 * CSS-переменных: значения подставляются в момент сборки строки.
 *
 * Плашка — **глубокая** ступень рампы (`--logo-1` в тёмной теме), а не светлый
 * `--primary`: на светлой плашке светло-лиловая «Л» терялась, а на глубокой
 * читаются и буква, и оба конца градиента.
 */
export const DARK_FAVICON_TRIPLES = {
  plate: '218 66% 12%',
  ramp: ['218 64% 34%', '215 76% 40%', '211 88% 46%', '205 100% 52%', '198 100% 58%', '192 100% 64%'],
  ink: ['204 100% 88%', '199 100% 92%', '194 100% 95%'],
  hi: '192 100% 94%',
} as const;

/**
 * Светлая палитра — блок `:root` из `globals.css`. Нужна снимкам для иконок
 * приложения и og-превью: они лежат на светлой подложке `#FAFAF8`, и тёмная
 * пара буквы на ней не читается. Плашки у снимка нет (прозрачный фон).
 */
export const LIGHT_LOGO_TRIPLES = {
  ramp: ['218 62% 35%', '215 72% 42%', '211 86% 48%', '205 96% 54%', '199 100% 60%', '193 100% 66%'],
  ink: ['205 100% 91%', '200 100% 94%', '195 100% 97%'],
  hi: '192 100% 97%',
} as const;

/**
 * Tailwind хранит цвет триплетом (`258 60% 55%`). В атрибут SVG такое значение
 * подставлять нельзя — нужен полноценный `hsl(...)`; запятые берём для
 * совместимости со старыми движками.
 */
function toCssColor(raw: string): string {
  const parts = raw.split(/[\s,/]+/).filter(Boolean);
  const [h, s, l] = parts;
  return `hsl(${h}, ${s}, ${l})`;
}

/**
 * Скругление плашки в единицах сетки знака (22 % стороны). Одно число на файл
 * иконки (`public/favicon.svg`) и на снимок (`src/assets/logo.svg`): иначе
 * вкладка и растры расходятся по форме, хотя рисунок один.
 */
export const FAVICON_PLATE_RADIUS = 22;

/** Цвета иконки вкладки: тёмная палитра знака, одна на обе темы. */
export const DARK_FAVICON_COLORS: FaviconColors = {
  plate: toCssColor(DARK_FAVICON_TRIPLES.plate),
  ramp: DARK_FAVICON_TRIPLES.ramp.map(toCssColor),
  ink: DARK_FAVICON_TRIPLES.ink.map(toCssColor) as [string, string, string],
  hi: toCssColor(DARK_FAVICON_TRIPLES.hi),
};

/**
 * Цвета светлого снимка (`src/assets/logo.svg` → иконки приложения и og).
 * Форма совпадает с `MarkPalette` из `components/brand/serialize.ts`, но
 * импортировать её отсюда нельзя (страж «utils не знает components»), а плашки
 * у снимка нет: он ложится на светлую подложку растров.
 */
export const LIGHT_LOGO_COLORS = {
  ramp: LIGHT_LOGO_TRIPLES.ramp.map(toCssColor),
  ink: LIGHT_LOGO_TRIPLES.ink.map(toCssColor) as [string, string, string],
  hi: toCssColor(LIGHT_LOGO_TRIPLES.hi),
  plate: null,
};
