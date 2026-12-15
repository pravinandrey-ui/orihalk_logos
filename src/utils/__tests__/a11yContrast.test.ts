import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AA_LARGE_TEXT,
  AA_NORMAL_TEXT,
  alphaBlend,
  contrastRatio,
  hslToRgb,
  parseCssColor,
  parseHslTriplet,
  relativeLuminance,
  textContrastMinimum,
  type Rgb,
} from '../a11yContrast';

/** Токены темы из CSS — источник правды для проверки контраста, а не копия чисел в тесте. */
const CSS = readFileSync(path.resolve(__dirname, '../../globals.css'), 'utf8');

function tokenBlock(selector: string): string {
  const start = CSS.indexOf(selector);
  expect(start, `блок ${selector} должен быть в globals.css`).toBeGreaterThanOrEqual(0);
  const open = CSS.indexOf('{', start);
  const close = CSS.indexOf('\n  }', open);
  return CSS.slice(open, close);
}

function token(block: string, name: string): Rgb {
  const match = block.match(new RegExp(`--${name}:\\s*([^;]+);`));
  expect(match, `--${name} должен быть объявлен`).not.toBeNull();
  const parsed = parseHslTriplet(match![1]);
  expect(parsed, `--${name}: ${match![1]}`).not.toBeNull();
  return parsed!;
}

const LIGHT = tokenBlock(':root');
const DARK = tokenBlock('  .dark {');

const BLACK: Rgb = { r: 0, g: 0, b: 0, a: 1 };
const WHITE: Rgb = { r: 255, g: 255, b: 255, a: 1 };

describe('a11yContrast: математика', () => {
  it('читает rgb()/rgba() и отвергает неизвестный формат', () => {
    expect(parseCssColor('rgb(12, 34, 56)')).toEqual({ r: 12, g: 34, b: 56, a: 1 });
    expect(parseCssColor('rgba(12, 34, 56, 0.6)')).toEqual({ r: 12, g: 34, b: 56, a: 0.6 });
    expect(parseCssColor('oklch(0.7 0.1 250)')).toBeNull();
  });

  it('переводит HSL-триплет и HSL 0…1 в RGB', () => {
    expect(parseHslTriplet('0 0% 0%')).toEqual(BLACK);
    expect(parseHslTriplet('0 0% 100%')).toEqual(WHITE);
    expect(hslToRgb(0, 0, 0.5)).toEqual({ r: 128, g: 128, b: 128 });
    expect(hslToRgb(1 / 3, 1, 0.5)).toEqual({ r: 0, g: 255, b: 0 });
  });

  it('накладывает полупрозрачный слой на фон', () => {
    const half = alphaBlend({ ...BLACK, a: 0.5 }, WHITE);
    expect(half.r).toBeCloseTo(127.5, 0);
    expect(half.a).toBe(1);
  });

  it('считает светлоту и контраст по WCAG', () => {
    expect(relativeLuminance(BLACK)).toBe(0);
    expect(relativeLuminance(WHITE)).toBe(1);
    expect(contrastRatio(WHITE, BLACK)).toBeCloseTo(21, 0);
    expect(contrastRatio(WHITE, WHITE)).toBe(1);
  });

  it('различает порог крупного и обычного текста', () => {
    expect(textContrastMinimum(12, 400)).toBe(AA_NORMAL_TEXT);
    expect(textContrastMinimum(20, 700)).toBe(AA_LARGE_TEXT);
    expect(textContrastMinimum(18.66, 700)).toBe(AA_LARGE_TEXT);
    expect(textContrastMinimum(24, 400)).toBe(AA_LARGE_TEXT);
  });
});

describe('a11yContrast: токены оформления', () => {
  const themes = [
    { name: 'светлая', block: LIGHT },
    { name: 'тёмная', block: DARK },
  ];

  for (const { name, block } of themes) {
    it(`${name} тема: текст на фоне и карточке читается (≥4.5:1)`, () => {
      const background = token(block, 'background');
      const card = token(block, 'card');
      for (const text of ['foreground', 'muted-foreground', 'card-foreground', 'popover-foreground']) {
        expect(contrastRatio(token(block, text), background), `${name}: ${text}/background`).toBeGreaterThanOrEqual(
          AA_NORMAL_TEXT
        );
        expect(contrastRatio(token(block, text), card), `${name}: ${text}/card`).toBeGreaterThanOrEqual(
          AA_NORMAL_TEXT
        );
      }
    });

    it(`${name} тема: семантические пары не зависят только от цвета`, () => {
      for (const pair of ['primary', 'danger', 'warning', 'success', 'info']) {
        expect(
          contrastRatio(token(block, `${pair}-foreground`), token(block, pair)),
          `${name}: ${pair}`
        ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      }
    });
  }

  /**
   * Регрессия аватара в шапке: буква названия книги — текст, а не декорация.
   * Полупрозрачная заливка `bg-muted-foreground/60` давала ~2.4:1 на светлом
   * фоне; непрозрачная — ≥4.5:1. Число 0.6 держим здесь как напоминание,
   * почему в `AppHeader.tsx` убрали модификатор прозрачности.
   */
  it('светлая тема: буква аватара требует непрозрачной заливки', () => {
    const muted = token(LIGHT, 'muted-foreground');
    const background = token(LIGHT, 'background');
    const foreground = token(LIGHT, 'background'); // text-background
    const translucent = alphaBlend({ ...muted, a: 0.6 }, background);
    expect(contrastRatio(foreground, translucent)).toBeLessThan(AA_NORMAL_TEXT);
    expect(contrastRatio(foreground, muted)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });
});
