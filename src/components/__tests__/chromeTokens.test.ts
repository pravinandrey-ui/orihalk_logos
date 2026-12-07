import { describe, it, expect } from 'vitest';
import * as workspace from '../workspace/workspaceChrome';
import * as section from '../layout/sectionChrome';

/**
 * Страж токенов оболочки: рабочая зона и разделы.
 *
 * Числа каркаса живут в двух модулях (`workspaceChrome.ts` — служебные строки и
 * колонки, `sectionChrome.ts` — страницы-разделы), а `lint:chrome` не даёт
 * записать их по месту. Здесь проверяется то, чего страж литералов не видит:
 * **значения** токенов и то, что два модуля не дублируют друг друга.
 *
 * Меняется число — меняется тест. Это вторая половина правила «одна высота у
 * всех контролов строки»: не только «нет литерала», но и «высота именно такая».
 *
 * Тест живёт там, где лежат оба реестра: `src/utils` не импортирует компоненты.
 */

/** Шкала Tailwind: класс размера → пиксели (шаг 4px = `0.25rem`). */
const PX: Record<string, number> = {
  '0': 0,
  '1': 4,
  '1.5': 6,
  '2': 8,
  '2.5': 10,
  '3': 12,
  '3.5': 14,
  '4': 16,
  '5': 20,
  '6': 24,
  '7': 28,
  '8': 32,
  '9': 36,
  '10': 40,
  '11': 44,
  '12': 48,
  '14': 56,
  '16': 64,
  '20': 80,
  '64': 256,
  '72': 288,
  '80': 320,
  '96': 384,
};

/** Именованная шкала ширин (`max-w-6xl` и т. п.) — пиксели не нужны, важно имя. */
const NAMED_WIDTH = /^(?:[2-7]xl|xs|sm|md|lg|xl)$/;

/** Размер из класса: `h-7`, `w-72`, `max-w-6xl`, `[@media(pointer:coarse)]:h-8`. */
function sizeOf(token: string): string | null {
  const match = token.match(/(?:^|:)(?:max-w|min-h|max-h|h|w)-([\w.[\]/-]+)$/);
  return match ? match[1] : null;
}

/** Пиксели токена по заданному префиксу (`h`, `w`, `max-w`). */
const px = (classes: string, prefix: 'h' | 'w' | 'max-w'): number | null => {
  const match = classes.match(new RegExp(`(?:^|\\s)${prefix}-([\\w.]+)(?:\\s|$)`));
  if (!match) return null;
  return PX[match[1]] ?? null;
};

/** Все строковые значения модуля — чтобы искать совпадения между модулями. */
const valuesOf = (namespace: object): string[] =>
  Object.values(namespace).filter((value): value is string => typeof value === 'string');

/**
 * Классы фиксированных размеров в строке. Ключевые слова (`w-full`, `h-auto`,
 * `min-h-0`) сюда не входят: `w-full` есть и у колонки, и у контейнера — это
 * не дубль числа, а разная роль.
 */
const dimensionClasses = (classes: string): string[] =>
  classes.split(/\s+/).filter(token => {
    const size = sizeOf(token);
    return size !== null && (size in PX || NAMED_WIDTH.test(size));
  });

describe('токены рабочей зоны', () => {
  it('верхняя служебная строка — 48px, нижняя — 44px', () => {
    expect(px(workspace.WORKSPACE_TOP_ROW, 'h')).toBe(48);
    expect(px(workspace.WORKSPACE_BOTTOM_ROW, 'h')).toBe(44);
  });

  it('обе колонки-панели одной ширины — 288px, рейл — 56px', () => {
    expect(px(workspace.PANEL_COLUMN, 'w')).toBe(288);
    expect(px(workspace.PANEL_RAIL, 'w')).toBe(56);
  });

  it('кнопка номера главы в рейле — отдельный ярус 36px', () => {
    expect(px(workspace.RAIL_BTN, 'h')).toBe(36);
    expect(px(workspace.RAIL_BTN, 'w')).toBe(36);
    // Ярус не подменяется кнопкой шапки: 36 ≠ 28.
    expect(workspace.RAIL_BTN).not.toBe(workspace.PANEL_HEADER_BTN);
  });

  it('кнопка шапки панели — 28px, на тач-указателе 32px', () => {
    expect(px(workspace.PANEL_HEADER_BTN, 'h')).toBe(28);
    expect(px(workspace.PANEL_HEADER_BTN, 'w')).toBe(28);
    expect(workspace.PANEL_HEADER_BTN).toMatch(/\[@media\(pointer:coarse\)\]:h-8/);
    expect(workspace.PANEL_HEADER_BTN).toMatch(/\[@media\(pointer:coarse\)\]:w-8/);
    // Тач-вариант — тот же шаг, что у `TOUCH_ROW_H`: 32px, а не «на глаз».
    expect(px(workspace.TOUCH_ROW_H.replace('[@media(pointer:coarse)]:', ''), 'h')).toBe(32);
  });

  it('полоса прогона — 48px и живёт в своём слоте', () => {
    expect(px(workspace.RUN_DOCK_ROW, 'h')).toBe(48);
    expect(workspace.RUN_DOCK_ROW).toBe(workspace.WORKSPACE_TOP_ROW);
    expect(workspace.WORKSPACE_DOCK_SLOT_ID).toBe('workspace-dock-slot');
  });

  it('верхняя строка рабочей зоны живёт в своём слоте на всю ширину окна', () => {
    // Слот — часть страницы (над тремя колонками), а не колонки: открытый раздел
    // справа не отбирает у строки ширину. Идентификатор — контракт между `Index`
    // и порталом `WorkspaceTopRow`, поэтому он закреплён здесь.
    expect(workspace.WORKSPACE_TOP_SLOT_ID).toBe('workspace-top-slot');
    expect(workspace.WORKSPACE_TOP_SLOT_ID).not.toBe(workspace.WORKSPACE_DOCK_SLOT_ID);
  });

  it('угол плашки — правый низ с равными отступами 12px', () => {
    // Один угол на все состояния: справа 12px, снизу 12px. Прежняя пара
    // `right-0 xl:right-14` читалась продолжением рейла значков и уходила от
    // правила «одинаковый небольшой отступ от кромки».
    expect(workspace.ACTIVITY_CORNER_RIGHT).toBe('right-3');
    expect(PX['3']).toBe(12);

    const parts = workspace.ACTIVITY_CORNER_BOTTOM.split(' ').filter(Boolean);
    expect(parts.length, 'низ — две раскладки одного значения').toBe(2);
    // Базовая раскладка (узкий экран) и `lg`-вариант — по одному `bottom-`.
    expect(parts[0]).not.toContain('lg:');
    expect(parts[1]).toContain('lg:');
    expect(parts[0]).toContain('var(--safe-bottom)');
    expect(parts[1]).toContain('var(--safe-bottom)');

    const rems = (value: string): number[] =>
      (value.match(/([\d.]+)rem/g) ?? []).map(entry => Number(entry.replace('rem', '')));
    const narrow = rems(parts[0]);
    const wide = rems(parts[1]);
    expect(narrow.length).toBe(1);
    expect(wide.length).toBe(1);
    // `lg`: те же 12px, что справа — отступ от кромки окна, а не от панели.
    expect(wide[0] * 16).toBe(12);
    // Узкий экран: тот же низ плюс высота пилюли форматирования (34px) и поля.
    expect(narrow[0] * 16 - wide[0] * 16).toBeGreaterThanOrEqual(34 + 8);
  });

  it('над модалом плашка стоит в том же правом низу', () => {
    const parts = workspace.ACTIVITY_MODAL_CORNER.split(' ').filter(Boolean);
    // Горизонталь — тот же токен: четыре состояния в одной точке окна.
    expect(parts[0]).toBe(workspace.ACTIVITY_CORNER_RIGHT);
    const bottoms = parts.filter(token => /(?:^|:)bottom-/.test(token));
    expect(bottoms.length, 'один низ на раскладку').toBe(2);
    // Телефон — над подвалом листа, `sm+` — ровно 12px от кромки.
    const narrow = Number((bottoms[0].match(/([\d.]+)rem/) ?? [])[1]);
    const wide = Number((bottoms[1].match(/([\d.]+)rem/) ?? [])[1]);
    expect(bottoms[0]).not.toContain('sm:');
    expect(bottoms[1]).toContain('sm:');
    expect(wide * 16).toBe(12);
    expect(narrow * 16 - wide * 16).toBeGreaterThanOrEqual(32 + 8);
  });

  it('карточка плашки — 360px и не шире экрана с полями 12px', () => {
    expect(workspace.ACTIVITY_CARD_WIDTH).toContain('w-[22.5rem]');
    const [width] = (workspace.ACTIVITY_CARD_WIDTH.match(/([\d.]+)rem/) ?? []).slice(1);
    expect(Number(width) * 16).toBe(360);
    expect(workspace.ACTIVITY_CARD_WIDTH).toContain('max-w-[calc(100vw-1.5rem)]');
  });
});

describe('токены разделов', () => {
  it('контейнер раздела — один ярус ширины (max-w-6xl)', () => {
    expect(section.SECTION_CONTAINER).toContain('max-w-6xl');
    expect(section.SECTION_CONTAINER).toContain('mx-auto');
  });

  it('ритм раздела — 20px между блоками', () => {
    expect(section.SECTION_STACK).toBe('space-y-5');
  });

  it('заголовок раздела — один кегль на все пять разделов', () => {
    expect(section.SECTION_TITLE).toContain('text-xl');
    expect(section.SECTION_TITLE).toContain('font-bold');
    // `text-2xl` — только название главы в редакторе (DESIGN_SYSTEM §2).
    expect(section.SECTION_TITLE).not.toContain('text-2xl');
  });
});

describe('модули не дублируют друг друга', () => {
  it('класс размера не объявлен в обоих модулях', () => {
    const workspaceClasses = new Set(valuesOf(workspace).flatMap(dimensionClasses));
    const sectionClasses = valuesOf(section).flatMap(dimensionClasses);
    const shared = sectionClasses.filter(token => workspaceClasses.has(token));
    expect(shared, `число объявлено дважды: ${shared.join(', ')}`).toEqual([]);
  });

  it('обратное направление тоже чисто', () => {
    const sectionClasses = new Set(valuesOf(section).flatMap(dimensionClasses));
    const workspaceClasses = valuesOf(workspace).flatMap(dimensionClasses);
    const shared = workspaceClasses.filter(token => sectionClasses.has(token));
    expect(shared, `число объявлено дважды: ${shared.join(', ')}`).toEqual([]);
  });
});
