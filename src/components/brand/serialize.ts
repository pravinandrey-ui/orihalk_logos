/**
 * Знак → строка SVG для `<link rel="icon">` и для снимков в `public/`.
 *
 * Отличия от разметки: цвета подставляются **в момент вызова** (в data-URI
 * `hsl(var(--logo-5))` некому вычислить — там нет CSS-каскада), ленты толще
 * (`thicknessScale`), просветы и серп убраны: на 16px дуга в 5° и полоска
 * в 2 единицы превращаются в пыль, а шаг сэмплирования дуг грубее (10° против
 * 6°) — иначе data-URI иконки вырастает втрое.
 * Опциональная плашка нужна вкладке: браузер рисует иконку и на светлой, и на
 * тёмной панели, поэтому знак ставится на плотную подложку цвета `--primary`.
 *
 * Геометрия берётся из того же `buildMark`, что и в разметке, поэтому снимок
 * вкладки не может разойтись с шапкой по числу лент или положению буквы.
 *
 * Живёт рядом с геометрией (`components/brand/`), а не в каталоге вариантов:
 * после удаления каталога это единственная причина, по которой `scripts/` не
 * мог собирать снимки из кода.
 */
import {
  LIGHT_FROM,
  LIGHT_TO,
  MARK_GRID,
  MARK_VIEW,
  RAMP_STOPS,
  buildMark,
  isInkRamp,
  type GradientRamp,
  type MarkSpec,
} from './markGeometry';

export interface MarkPalette {
  /** Рампа кольца `--logo-1 … --logo-6` по порядку: тёмный → светлый. */
  ramp: string[];
  /**
   * Пара буквы `--logo-ink-1 … --logo-ink-3` по порядку: глубокий → светлый.
   * В светлой теме это тёмный аметист, в тёмной — светлый лиловый; буква
   * не может краситься рампой кольца, иначе сливается с его светлой ступенью.
   */
  ink: [string, string, string];
  /** Просвет между лентами (`--logo-hi`); на иконке не рисуется, но нужен как запасной цвет. */
  hi: string;
  /** Подложка-плашка (скруглённый квадрат). `null`/нет — прозрачный фон. */
  plate?: string | null;
  /** Радиус плашки в единицах сетки. */
  plateRadius?: number;
}

/**
 * Экранирование значений: цвета приходят из константы палитры, но подставляются
 * в атрибут — кавычка тоже экранируется, иначе значение вылезло бы из него.
 */
const escape = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Стопы рампы в готовых цветах: индексы токенов те же, что в разметке. Рампа
 * выбирает и семью токенов — кольцо читает `palette.ramp`, буква `palette.ink`.
 */
function gradientMarkup(id: string, ramp: GradientRamp, palette: MarkPalette): string {
  const colors: string[] = isInkRamp(ramp) ? palette.ink : palette.ramp;
  const stops = RAMP_STOPS[ramp]
    .map(stop => {
      const color = escape(colors[stop.token] ?? palette.hi);
      return `<stop offset="${stop.offset}" stop-color="${color}"/>`;
    })
    .join('');
  return (
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" ` +
    `x1="${LIGHT_FROM.x}" y1="${LIGHT_FROM.y}" x2="${LIGHT_TO.x}" y2="${LIGHT_TO.y}">` +
    `${stops}</linearGradient>`
  );
}

/**
 * Знак в виде готового SVG-документа. `width`/`height` — только для растрового
 * рендера (`brand:assets`); в data-URI размер задаёт вкладка браузера.
 */
export function markToSvgMarkup(spec: MarkSpec, palette: MarkPalette): string {
  // Шаг 10° вместо 6° и без белого серпа: на 16px серп — пыль, а лишние точки
  // дуг раздувают data-URI иконки втрое.
  const mark = buildMark(spec, {
    thicknessScale: 1.25,
    highlights: false,
    sheen: false,
    stepDeg: 10,
  });

  const plate = palette.plate
    ? `<rect width="${MARK_GRID}" height="${MARK_GRID}" rx="${palette.plateRadius ?? 18}" ` +
      `fill="${escape(palette.plate)}"/>`
    : '';

  const gradients: string[] = [];
  const paths: string[] = [];

  for (const [layerIndex, layer] of mark.layers.entries()) {
    for (const [bandIndex, band] of layer.bands.entries()) {
      // У белого серпа стопов нет: это одна заливка, и градиент ему не нужен.
      if (band.ramp === 'sheen') {
        paths.push(`<path d="${band.d}" fill="${escape(palette.hi)}"/>`);
        continue;
      }
      const id = `r${layerIndex}_${bandIndex}`;
      gradients.push(gradientMarkup(id, band.ramp, palette));
      paths.push(`<path d="${band.d}" fill="url(#${id})"/>`);
    }
  }
  for (const [legIndex, leg] of mark.letter.legs.entries()) {
    // У буквы `sheen` не бывает: ноги всегда градиентные — и всегда из пары
    // `ink`, поэтому цвет буквы в data-URI тот же, что в шапке.
    const ramp: GradientRamp = leg.ramp === 'sheen' ? 'inkLight' : leg.ramp;
    const id = `l${legIndex}`;
    gradients.push(gradientMarkup(id, ramp, palette));
    paths.push(`<path d="${leg.d}" fill="url(#${id})"/>`);
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK_VIEW}" ` +
    `width="${MARK_GRID}" height="${MARK_GRID}">` +
    `${plate}<defs>${gradients.join('')}</defs>${paths.join('')}</svg>`
  );
}
