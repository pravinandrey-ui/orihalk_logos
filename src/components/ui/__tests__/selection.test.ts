import { describe, expect, it } from 'vitest';
import {
  HOVER_SURFACE,
  SELECTABLE_ROW,
  SELECTED_SURFACE,
  focusRingClass,
  iconActiveClass,
  navRowClass,
  selectableCardClass,
  selectableChipClass,
  selectableRowClass,
} from '../selection';

/**
 * Markup-контракт доктрины выбора: `zinc-50` + акцент, а не фиолетовая заливка.
 *
 * Тест держит главный инвариант рефакторинга: `primary` не бывает фоном
 * выбранного элемента. Если кто-то вернёт `bg-primary/5`, страж `lint:design`
 * промолчит на статичной строке — здесь это ловится.
 */

/** Сплошная заливка `primary` (не `bg-primary/5` и не `border-l-primary`). */
const SOLID_PRIMARY = /bg-primary(?![-/\w])/;

describe('токены выбора', () => {
  it('выбранная строка: нейтральная поверхность и акцентная полоса слева', () => {
    const classes = selectableRowClass(true);
    expect(classes).toContain('bg-zinc-50');
    expect(classes).toContain('border-l-4');
    expect(classes).toContain('border-l-primary');
    expect(classes).toContain('shadow-sm');
    expect(classes).not.toMatch(SOLID_PRIMARY);
  });

  it('невыбранная строка: белая поверхность с hover', () => {
    const classes = selectableRowClass(false);
    expect(classes).toContain('bg-white');
    expect(classes).toContain('hover:bg-zinc-50');
    expect(classes).not.toMatch(SOLID_PRIMARY);
  });

  it('выбранная карточка: рамка primary вместо полосы (сетка не сдвигается)', () => {
    const classes = selectableCardClass(true);
    expect(classes).toContain('border-primary/30');
    expect(classes).toContain('bg-zinc-50');
    expect(classes).not.toMatch(SOLID_PRIMARY);
  });

  it('выбранный чип: нейтральный фон, не заливка primary', () => {
    const classes = selectableChipClass(true);
    expect(classes).toContain('bg-zinc-50');
    expect(classes).not.toMatch(SOLID_PRIMARY);
  });

  it('тёмная тема парна: у каждой поверхности есть dark-пара', () => {
    for (const classes of [
      selectableRowClass(true),
      selectableRowClass(false),
      selectableCardClass(true),
      selectableCardClass(false),
      selectableChipClass(true),
      selectableChipClass(false),
    ]) {
      expect(classes).toContain('dark:');
    }
  });

  it('SELECTABLE_ROW — только форма и переход, без цвета', () => {
    expect(SELECTABLE_ROW).toContain('rounded-xl');
    expect(SELECTABLE_ROW).toContain('border');
    expect(SELECTABLE_ROW).toContain('transition-colors');
    expect(SELECTABLE_ROW).not.toContain('bg-');
  });
});

describe('язык состояний', () => {
  it('hover и выбранная поверхность — одна пара на всё приложение', () => {
    expect(HOVER_SURFACE).toBe('hover:bg-zinc-100/70 dark:hover:bg-zinc-800/60');
    expect(SELECTED_SURFACE).toContain('bg-zinc-50');
    // Тёмная подложка выбора обязана быть заметной: `zinc-800/40` на карточке
    // давала 1,1:1, и выбранная строка не отличалась от обычной. Поэтому здесь
    // именно `zinc-700/60` — сигнал выбора, а не «тише hover».
    expect(SELECTED_SURFACE).toContain('dark:bg-zinc-700/60');
  });

  it('активная иконка — насыщенный текст и подложка, без primary-заливки', () => {
    const active = iconActiveClass(true);
    expect(active).toContain('bg-zinc-100/70');
    expect(active).toContain('text-zinc-900');
    expect(active).toContain('dark:bg-zinc-800/60');
    expect(active).toContain('dark:text-zinc-100');
    expect(active).not.toMatch(/bg-primary(?![-/\w])/);
    expect(active).not.toContain('text-primary');

    const idle = iconActiveClass(false);
    expect(idle).toContain(HOVER_SURFACE);
    expect(idle).toContain('text-muted-foreground');
    expect(idle).not.toMatch(/bg-primary(?![-/\w])/);
  });

  it('строка навигации держит полосу при обоих состояниях (текст не сдвигается)', () => {
    expect(navRowClass(true)).toContain('border-l-primary');
    expect(navRowClass(true)).toContain(SELECTED_SURFACE.split(' ')[0]);
    expect(navRowClass(true)).toContain('dark:');
    // В покое полоса прозрачная, но занимает те же 4px.
    expect(navRowClass(false)).toContain('border-l-transparent');
    expect(navRowClass(true)).toContain('border-l-4');
    expect(navRowClass(false)).toContain('border-l-4');
    expect(navRowClass(false)).not.toMatch(/bg-primary(?![-/\w])/);
  });

  it('focus-ring одинаков у всех состояний', () => {
    for (const classes of [iconActiveClass(true), iconActiveClass(false), navRowClass(true)]) {
      expect(classes).toContain(focusRingClass);
    }
    expect(focusRingClass).toContain('focus-visible:ring-2');
    expect(focusRingClass).toContain('focus-visible:ring-ring');
  });
});
