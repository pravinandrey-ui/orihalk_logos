import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DARK_FAVICON_TRIPLES, LIGHT_LOGO_TRIPLES } from '../../../utils/brandFavicon';

/**
 * Палитра знака — страж по `globals.css`, а не по коду.
 *
 * Что держим:
 * (1) **в тёмной теме нет белого**. Белый просвет на верхней ступени кольца
 *     неразличим, а на графите выглядит наклейкой; вернуть `0 0% 100%` в
 *     `--logo-*` внутри `.dark` — значит снова получить белую полосу.
 * (2) **константы снимков совпадают с CSS**. Иконка вкладки и оба файла в
 *     `public/` живут вне каскада, поэтому цвета в них — копии триплетов
 *     (`utils/brandFavicon.ts`). Копия, разошедшаяся с CSS, — это «иконка
 *     поблёкла», а не ошибка сборки, поэтому здесь сверяется каждый токен.
 * (3) **рампа растёт по светлоте**: шесть ступеней от тёмной к светлой, иначе
 *     «левая нога светлее правой» и весь градиент перестают читаться.
 * (4) **контраст из `docs/brand/README.md`**: буква к фону ≥ 4,5:1 в обеих
 *     темах, просвет к прилегающей ленте ≥ 1,5:1.
 */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CSS = readFileSync(resolve(ROOT, 'src/globals.css'), 'utf8');

/** Тело блока по началу селектора: считаем фигурные скобки, потому что блоки вложены. */
function blockBody(css: string, pattern: string): string {
  const start = css.indexOf(pattern);
  if (start < 0) throw new Error(`в globals.css нет блока «${pattern}»`);
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1;
    else if (css[index] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, index);
    }
  }
  throw new Error(`блок «${pattern}» не закрыт`);
}

/** Объявления блока: имя токена → значение. */
function declarations(body: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const match of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    out.set(match[1], match[2].trim());
  }
  return out;
}

const ROOT_DECLARATIONS = declarations(blockBody(CSS, ':root {'));
const DARK_DECLARATIONS = declarations(blockBody(CSS, '.dark {'));

/** HSL-триплет `263 72% 22%` → [263, 72, 22]. */
function triple(value: string): [number, number, number] {
  const match = value.match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/);
  if (!match) throw new Error(`не hsl-триплет: ${value}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * Значение токена в блоке: блок может ссылаться на сырой триплет в `:root`
 * (`--logo-1: var(--logo-l1)`), поэтому ссылки разворачиваются.
 */
function tokenValue(block: Map<string, string>, name: string): string {
  const raw = block.get(name);
  if (raw === undefined) throw new Error(`токен --${name} не объявлен`);
  const reference = raw.match(/^var\(--([\w-]+)\)$/);
  if (!reference) return raw;
  const target = ROOT_DECLARATIONS.get(reference[1]);
  if (target === undefined) throw new Error(`ссылка на неизвестный токен --${reference[1]}`);
  return target;
}

/** Относительная яркость по WCAG 2.1. */
function luminance(value: string): number {
  const [hue, saturation, lightness] = triple(value);
  const s = saturation / 100;
  const l = lightness / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = hue / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const base: [number, number, number] =
    hp < 1
      ? [c, x, 0]
      : hp < 2
        ? [x, c, 0]
        : hp < 3
          ? [0, c, x]
          : hp < 4
            ? [0, x, c]
            : hp < 5
              ? [x, 0, c]
              : [c, 0, x];
  const m = l - c / 2;
  const [r, g, b] = base.map(channel => {
    const scaled = channel + m;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(first: string, second: string): number {
  const a = luminance(first);
  const b = luminance(second);
  const high = Math.max(a, b);
  const low = Math.min(a, b);
  return (high + 0.05) / (low + 0.05);
}

describe('палитра знака', () => {
  it('не оставляет белого в тёмной теме', () => {
    for (const [name, value] of DARK_DECLARATIONS) {
      if (!name.startsWith('logo')) continue;
      expect(value.replace(/\s+/g, ' '), `--${name}`).not.toBe('0 0% 100%');
    }

    // Просвет и серп — светло-лиловые (94%), а не белые: на верхней ступени
    // кольца (`252 100% 78%`) белая полоса не читается.
    expect(triple(tokenValue(DARK_DECLARATIONS, 'logo-hi'))[2]).toBe(94);
  });

  it('объявляет пару буквы в светлой и тёмной темах', () => {
    for (const [label, block] of [
      [':root', ROOT_DECLARATIONS],
      ['.dark', DARK_DECLARATIONS],
    ] as const) {
      for (const index of [1, 2, 3]) {
        expect(block.has(`logo-ink-${index}`), `${label}: --logo-ink-${index}`).toBe(true);
        expect(triple(tokenValue(block, `logo-ink-${index}`))[2], `${label}: ink-${index}`).toBeGreaterThan(
          0
        );
      }
    }
  });

  it('держит обе рампы растущими по светлоте: каждая ступень светлее предыдущей', () => {
    for (const prefix of ['logo-l', 'logo-d']) {
      const lightness = [1, 2, 3, 4, 5, 6].map(i => triple(ROOT_DECLARATIONS.get(`${prefix}${i}`) ?? '')[2]);
      expect(lightness, prefix).toHaveLength(6);
      for (let index = 1; index < lightness.length; index += 1) {
        expect(lightness[index], `${prefix}${index}`).toBeGreaterThan(lightness[index - 1]);
      }
    }
  });

  it('совпадает с константами тёмного снимка: иконка не может разойтись с `.dark`', () => {
    for (const [index, value] of DARK_FAVICON_TRIPLES.ramp.entries()) {
      expect(value, `ramp[${index}]`).toBe(tokenValue(DARK_DECLARATIONS, `logo-${index + 1}`));
    }
    for (const [index, value] of DARK_FAVICON_TRIPLES.ink.entries()) {
      expect(value, `ink[${index}]`).toBe(tokenValue(DARK_DECLARATIONS, `logo-ink-${index + 1}`));
    }
    expect(DARK_FAVICON_TRIPLES.hi).toBe(tokenValue(DARK_DECLARATIONS, 'logo-hi'));
    // Плашка — глубокая ступень рампы, а не светлый `--primary`: на светлой
    // плашке светло-лиловая «Л» теряется.
    expect(DARK_FAVICON_TRIPLES.plate).toBe(tokenValue(DARK_DECLARATIONS, 'logo-1'));
  });

  it('совпадает с константами светлого снимка: он снят с `:root`', () => {
    for (const [index, value] of LIGHT_LOGO_TRIPLES.ramp.entries()) {
      expect(value, `ramp[${index}]`).toBe(ROOT_DECLARATIONS.get(`logo-l${index + 1}`));
    }
    for (const [index, value] of LIGHT_LOGO_TRIPLES.ink.entries()) {
      expect(value, `ink[${index}]`).toBe(ROOT_DECLARATIONS.get(`logo-link${index + 1}`));
    }
    expect(LIGHT_LOGO_TRIPLES.hi).toBe(ROOT_DECLARATIONS.get('logo-lhi'));
  });

  it('держит контраст из docs/brand/README.md: буква к фону ≥ 4,5:1', () => {
    // Светлая тема: буква глубокая, панель белая. Тёмная: буква светлая,
    // панель — графит из `--background` (222 12% 10%).
    const white = '0 0% 100%';
    for (const index of [1, 2, 3]) {
      expect(
        contrast(tokenValue(ROOT_DECLARATIONS, `logo-ink-${index}`), white),
        `светлая тема, ink-${index}`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(tokenValue(DARK_DECLARATIONS, `logo-ink-${index}`), '222 12% 10%'),
        `тёмная тема, ink-${index}`
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('держит просвет различимым: ≥ 1,5:1 к прилегающей ленте в обеих темах', () => {
    // Это линия-разделитель, а не текст: порог 1,5:1, а не 4,5:1.
    expect(
      contrast(
        tokenValue(ROOT_DECLARATIONS, 'logo-hi'),
        tokenValue(ROOT_DECLARATIONS, 'logo-6')
      )
    ).toBeGreaterThanOrEqual(1.5);
    expect(
      contrast(tokenValue(DARK_DECLARATIONS, 'logo-hi'), tokenValue(DARK_DECLARATIONS, 'logo-6'))
    ).toBeGreaterThanOrEqual(1.5);
  });
});
