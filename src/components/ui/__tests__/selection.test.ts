import { describe, expect, it } from 'vitest';
import {
  HOVER_SURFACE,
  SELECTABLE_ROW,
  SELECTED_SURFACE,
  catalogRowClass,
  chipClass,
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
    expect(classes).toContain('bg-muted');
    expect(classes).toContain('border-l-4');
    expect(classes).toContain('border-l-primary');
    expect(classes).toContain('shadow-sm');
    // Граница семантическая: zinc-мост «Глубины» красит zinc-200 цветом текста.
    expect(classes).toContain('border-border');
    expect(classes).not.toMatch(SOLID_PRIMARY);
  });

  it('невыбранная строка: поверхность card с hover', () => {
    const classes = selectableRowClass(false);
    expect(classes).toContain('bg-card');
    expect(classes).toContain('hover:bg-muted');
    expect(classes).toContain('border-border');
    expect(classes).not.toMatch(SOLID_PRIMARY);
  });

  /**
   * Zinc-мост «Глубины» красит `zinc-200`/`zinc-50` цветом текста, а `--color-*
   * белых поверхностей` — почти белым. Любая светлая пара в строке или чипе
   * превращалась в белую рамку/заливку на тёмном фоне.
   */
  it('строки и чипы не содержат светлых zinc-поверхностей и рамок', () => {
    const surfaces = [
      selectableRowClass(true),
      selectableRowClass(false),
      navRowClass(true),
      navRowClass(false),
      selectableChipClass(true),
      selectableChipClass(false),
      chipClass(true),
      chipClass(false),
      catalogRowClass(true, false),
      catalogRowClass(false, true),
      catalogRowClass(false, false),
    ];
    for (const classes of surfaces) {
      expect(classes).not.toMatch(/(?:^|\s)bg-white(?:\s|$)/);
      expect(classes).not.toMatch(/(?:^|\s)bg-zinc-50(?:\s|$)/); // design-allow: проверка отсутствия старого токена, а не его использование
      expect(classes).not.toMatch(/(?:^|\s)border-zinc-200(?:\/[^ ]*)?(?:\s|$)/);
    }
  });

  it('выбранная карточка: рамка primary вместо полосы (сетка не сдвигается)', () => {
    const classes = selectableCardClass(true);
    expect(classes).toContain('border-primary/30');
    expect(classes).toContain('bg-muted');
    expect(classes).not.toMatch(SOLID_PRIMARY);
  });

  it('выбранный чип: нейтральный фон, не заливка primary', () => {
    const classes = selectableChipClass(true);
    expect(classes).toContain('bg-muted');
    expect(classes).toContain('border-primary/40');
    expect(classes).not.toMatch(SOLID_PRIMARY);
  });

  it('чип-переключатель: семантические поверхности в обоих состояниях', () => {
    expect(chipClass(true)).toContain('bg-muted');
    expect(chipClass(false)).toContain('bg-card');
    expect(chipClass(false)).toContain('border-border');
    for (const classes of [chipClass(true), chipClass(false)]) {
      expect(classes).toContain('rounded-xl');
      expect(classes).not.toMatch(SOLID_PRIMARY);
    }
  });

  it('строка каталога: фокус и выбор — та же нейтральная поверхность', () => {
    const focused = catalogRowClass(true, false);
    const selected = catalogRowClass(false, true);
    const idle = catalogRowClass(false, false);
    expect(focused).toContain('bg-muted');
    expect(selected).toContain('bg-muted');
    expect(idle).toContain('bg-card');
    for (const classes of [focused, selected, idle]) {
      expect(classes).toContain('border-border');
      expect(classes).toContain('border-l-4');
      expect(classes).not.toMatch(SOLID_PRIMARY);
    }
    expect(focused).toContain('border-l-primary');
    expect(selected).toContain('border-l-primary');
    expect(idle).toContain('border-l-transparent');
  });

  it('тёмная тема не требует dark-пары у семантических поверхностей', () => {
    // `bg-card`/`bg-muted`/`border-border` переключаются всеми тремя темами
    // через CSS-переменные; ручная `dark:`-пара здесь была бы вторым источником
    // правды и снова разошлась бы с «Глубиной».
    for (const classes of [
      selectableRowClass(true),
      selectableRowClass(false),
      selectableCardClass(true),
      selectableCardClass(false),
      selectableChipClass(true),
      selectableChipClass(false),
    ]) {
      expect(classes).toMatch(/(?:bg-card|bg-muted)/);
      // У выбранной карточки рамка акцентная, у остальных — семантическая.
      expect(classes).toMatch(/(?:border-border|border-primary)/);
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
    // Семантический токен сам переключается всеми темами: в «Глубине» старый
    // `bg-zinc-50` давал почти белую подложку выбранной строки.
    expect(SELECTED_SURFACE).toBe('bg-muted');
    expect(SELECTED_SURFACE).not.toMatch(/zinc|white/);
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
    // Рамка семантическая: в «Глубине» zinc-200 превращается в цвет текста.
    expect(navRowClass(true)).toContain('border-border');
    expect(navRowClass(false)).toContain('border-border');
    expect(navRowClass(true)).not.toContain('border-zinc-200');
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
    // Отступ только в фокусе и цветом `--background`: голый `ring-offset-1`
    // рисовал белую рамку 1px вокруг выбранной строки даже без фокуса.
    expect(focusRingClass).toContain('focus-visible:ring-offset-1');
    expect(focusRingClass).toContain('focus-visible:ring-offset-background');
    expect(focusRingClass).not.toMatch(/(?:^|\s)ring-offset-/);
  });
});
