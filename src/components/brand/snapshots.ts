/**
 * Снимки знака для файлов: `src/assets/logo.svg` и `public/favicon.svg`.
 *
 * Зачем модуль: растр (`favicon.ico`, `icon-*.png`, `apple-touch-icon.png`,
 * `og-image.png`) собирается браузером из этих двух SVG
 * (`scripts/gen-brand-assets.mjs`), а рисовать их руками нельзя — знак живёт в
 * коде. Строки собираются тем же `markToSvgMarkup`, что и знак шапки, поэтому
 * снимок не может разойтись с ним по числу лент или положению «Л».
 *
 * Почему из кода, а не «положить рядом копию»: копия уже расходилась — файлы
 * описывали вариант 1, а приложение рисовало вариант 51. Отсюда два страж:
 * `npm run brand:svg` пересобирает файлы, а
 * `components/brand/__tests__/brandSnapshots.test.ts` сравнивает их содержимое
 * с этим модулем побайтово.
 *
 * Палитры — из `utils/brandFavicon.ts` (тёмный набор — блок `.dark`, светлый —
 * `:root`). Импорт идёт из `utils` в `components`, а не наоборот: обратное
 * направление запрещено стражем импортов.
 */
import { CHOSEN_MARK } from './chosenMark';
import { markToSvgMarkup } from './serialize';
import {
  DARK_FAVICON_COLORS,
  FAVICON_PLATE_RADIUS,
  LIGHT_LOGO_COLORS,
} from '../../utils/brandFavicon';

interface BrandSnapshot {
  /** Путь от корня репозитория. */
  path: string;
  /** Полное содержимое файла, включая шапку-комментарий. */
  content: string;
}

/** Шапка-комментарий: пустая строка — пустая строка, без лишних пробелов. */
function comment(...lines: string[]): string {
  return `<!--\n${lines.map(line => (line ? `  ${line}` : '')).join('\n')}\n-->\n`;
}

/** Снимок для иконок приложения и og-превью: светлая палитра, без плашки. */
const LOGO_SNAPSHOT_PATH = 'src/assets/logo.svg';

/** Снимок для вкладки и PWA: тёмная палитра на глубокой плашке. */
const FAVICON_SNAPSHOT_PATH = 'public/favicon.svg';


/** Содержимое всех снимков: единственный источник для скрипта и теста. */
export function buildBrandSnapshots(): BrandSnapshot[] {
  return [
    {
      path: LOGO_SNAPSHOT_PATH,
      content:
        comment(
          'Снимок знака «ОЛ» для иконок приложения и og-превью.',
          '',
          'Источник правды — `src/components/brand/chosenMark.ts` (геометрия) и',
          'блок `:root` в `src/globals.css` (цвета). Руками не правится:',
          '`npm run brand:svg`. Сверяет `brandSnapshots.test.ts`.',
          '',
          'Плашки нет: растр кладётся на светлую подложку `#FAFAF8` (`npm run brand:assets`).'
        ) +
        markToSvgMarkup(CHOSEN_MARK, LIGHT_LOGO_COLORS) +
        '\n',
    },
    {
      path: FAVICON_SNAPSHOT_PATH,
      content:
        comment(
          'Снимок знака «ОЛ» для вкладки и PWA: тот же рисунок, что в шапке.',
          '',
          'Источник правды — `src/components/brand/chosenMark.ts` (геометрия) и',
          'блок `.dark` в `src/globals.css` (цвета). Руками не правится:',
          '`npm run brand:svg`. Сверяет `brandSnapshots.test.ts`.',
          '',
          'Палитра всегда тёмная, плашка — глубокая ступень рампы: иконка одна в',
          'обеих темах и читается на любой панели браузера. Это единственный',
          'источник иконки вкладки (`STATIC_FAVICON` в `utils/brandFavicon.ts`):',
          'data-URI приложение больше не собирает.'
        ) +
        markToSvgMarkup(CHOSEN_MARK, {
          ...DARK_FAVICON_COLORS,
          plateRadius: FAVICON_PLATE_RADIUS,
        }) +
        '\n',
    },
  ];
}
