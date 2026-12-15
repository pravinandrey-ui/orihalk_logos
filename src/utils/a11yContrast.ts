/**
 * Математика контраста для проверок доступности.
 *
 * Чистая функция без DOM: её используют unit-тесты токенов из `globals.css` и
 * e2e-спек доступности. Страница отдаёт только готовые цвета, а счёт делает
 * здесь, в Node. Так порог WCAG живёт в одном месте и не расходится между
 * «тестом на странице» и «тестом на разметке».
 */

/** WCAG AA: обычный текст ≥4.5:1, крупный ≥3:1. */
export const AA_NORMAL_TEXT = 4.5;
export const AA_LARGE_TEXT = 3;

/** Порог «крупного» текста: 24px или 18.66px при полужирном. */
const LARGE_TEXT_PX = 24;
const LARGE_BOLD_TEXT_PX = 18.66;

export interface Rgb {
  r: number;
  g: number;
  b: number;
  /** 0…1. У «плоских» строк из CSS всегда 1. */
  a: number;
}

/** `rgb()/rgba()` из `getComputedStyle`. Возвращает null для неизвестного формата. */
export function parseCssColor(value: string): Rgb | null {
  const match = value.match(
    /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)$/i
  );
  if (!match) return null;
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] === undefined ? 1 : Number(match[4]),
  };
}

/** Токен вида `220 9% 45%` из `globals.css` → непрозрачный RGB. */
export function parseHslTriplet(value: string): Rgb | null {
  const match = value.match(/^\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*$/);
  if (!match) return null;
  const h = Number(match[1]) / 360;
  const s = Number(match[2]) / 100;
  const l = Number(match[3]) / 100;
  return { ...hslToRgb(h, s, l), a: 1 };
}

/** HSL (все компоненты 0…1) → RGB. */
export function hslToRgb(h: number, s: number, l: number): Omit<Rgb, 'a'> {
  if (s === 0) {
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number): number => {
    let normalized = t;
    if (normalized < 0) normalized += 1;
    if (normalized > 1) normalized -= 1;
    if (normalized < 1 / 6) return p + (q - p) * 6 * normalized;
    if (normalized < 1 / 2) return q;
    if (normalized < 2 / 3) return p + (q - p) * (2 / 3 - normalized) * 6;
    return p;
  };
  return {
    r: Math.round(channel(h + 1 / 3) * 255),
    g: Math.round(channel(h) * 255),
    b: Math.round(channel(h - 1 / 3) * 255),
  };
}

/** Накладывает полупрозрачный слой на фон: результат всегда непрозрачный. */
export function alphaBlend(fg: Rgb, bg: Rgb): Rgb {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  };
}

/** Относительная светлота по формуле WCAG 2.x. */
export function relativeLuminance(color: Rgb): number {
  const channel = (value: number): number => {
    const normalized = value / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : Math.pow((normalized + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

/** Контраст двух непрозрачных цветов (1…21). Полупрозрачные слои фона нужно сначала наложить. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** Требуемый контраст для given size/weight: 3:1 для крупного текста, иначе 4.5:1. */
export function textContrastMinimum(fontSizePx: number, fontWeight: number): number {
  if (fontSizePx >= LARGE_TEXT_PX) return AA_LARGE_TEXT;
  if (fontSizePx >= LARGE_BOLD_TEXT_PX && fontWeight >= 700) return AA_LARGE_TEXT;
  return AA_NORMAL_TEXT;
}
