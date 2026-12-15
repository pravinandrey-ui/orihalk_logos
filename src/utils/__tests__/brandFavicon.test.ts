import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DARK_FAVICON_COLORS,
  DARK_FAVICON_TRIPLES,
  FAVICON_LINK_ID,
  LIGHT_LOGO_COLORS,
  STATIC_FAVICON,
} from '../brandFavicon';

/**
 * Иконка вкладки — **один статический файл**, а не data-URI.
 *
 * Почему переписан тест: раньше он проверял сборку `data:image/svg+xml,…` и
 * подмену `href` живого `<link>`. Chrome такую подмену перечитывал не всегда и
 * показывал «битую» иконку — а тест при этом зеленел, потому что смотрел только
 * на наличие `<link>`. Теперь обещание другое: `index.html` ссылается ровно на
 * `STATIC_FAVICON`, файл существует, и это тот же рисунок, что в снимках.
 *
 * Палитры здесь — константы, а не `getComputedStyle`: SVG-файл живёт вне
 * CSS-каскада. Совпадение констант с `globals.css` держит
 * `components/brand/__tests__/logoPalette.test.ts`.
 */

const ROOT = resolve(__dirname, '../../../');

describe('адрес иконки', () => {
  it('ведёт на статический файл с меткой версии', () => {
    expect(STATIC_FAVICON).toBe('/favicon.svg?v=5');
  });

  it('index.html ссылается на то же самое и не дублирует rel="icon"', () => {
    // Комментарии снимаются: в разметке есть пояснение, почему второго
    // `<link rel="icon">` быть не должно, и литерал в нём — не тег. Считаем
    // только фактические элементы.
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    // Ровно одна точка объявления иконки: второй `rel="icon"` конкурирует с
    // первым, и Chrome выбирает не тот, что ожидали.
    // Тег целиком, а не обрывок до `rel`: только так видно, что `href` и `id`
    // стоят в объявлении иконки, а не в соседнем теге.
    const icons = html.match(/<link\b[^>]*\brel="icon"[^>]*>/g) ?? [];
    expect(icons).toHaveLength(1);
    expect(icons[0]).toContain(`href="${STATIC_FAVICON}"`);
    expect(icons[0]).toContain(`id="${FAVICON_LINK_ID}"`);
  });

  it('файл иконки существует и содержит тот же viewBox', () => {
    const svg = readFileSync(resolve(ROOT, 'public/favicon.svg'), 'utf8');
    expect(svg).toContain('viewBox="0 0 100 100"');
    expect(svg).toContain('<rect');
    expect(svg.match(/<path /g) ?? []).toHaveLength(4);
  });
});

describe('палитры снимков', () => {
  it('переводит триплеты в готовые `hsl(...)`: в атрибут SVG их не подставить', () => {
    expect(DARK_FAVICON_TRIPLES.plate).toBe('218 66% 12%');
    expect(DARK_FAVICON_COLORS.plate).toBe('hsl(218, 66%, 12%)');
    // Рампа полная: шесть ступеней, тёмная → светлая.
    expect(DARK_FAVICON_COLORS.ramp).toHaveLength(6);
    expect(DARK_FAVICON_COLORS.ramp[0]).toBe('hsl(218, 64%, 34%)');
    expect(DARK_FAVICON_COLORS.ramp[5]).toBe('hsl(192, 100%, 64%)');
    // Пара буквы — светлая: плитка тёмная.
    expect(DARK_FAVICON_COLORS.ink).toHaveLength(3);
    expect(DARK_FAVICON_COLORS.hi).toBe('hsl(192, 100%, 94%)');
  });

  it('светлый снимок прозрачен и читается на светлой подложке', () => {
    expect(LIGHT_LOGO_COLORS.plate).toBeNull();
    expect(LIGHT_LOGO_COLORS.ramp).toHaveLength(6);
    expect(LIGHT_LOGO_COLORS.ramp[0]).toBe('hsl(218, 62%, 35%)');
    // Плитка тёмная, поэтому буква светлая и в светлой теме.
    expect(LIGHT_LOGO_COLORS.ink[0]).toBe('hsl(205, 100%, 91%)');
    expect(LIGHT_LOGO_COLORS.ramp.every(color => color.startsWith('hsl('))).toBe(true);
  });
});
