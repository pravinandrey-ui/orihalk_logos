import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { OrichalcLogosLogo } from '../OrichalcLogosLogo';
import { CHOSEN_MARK } from '../chosenMark';
import { markMotion, type MarkSpec } from '../markGeometry';

/**
 * Ось вращения знака.
 *
 * Баг, который здесь закреплён, был не «эстетикой», а ошибкой оси: у SVG-группы
 * `transform-origin` по умолчанию `0 0`, поэтому `animate-spin` крутил кольцо
 * вокруг левого верхнего угла `viewBox` — знак описывал круг, а не вращался на
 * месте. Лечится парой свойств на группе слоя, и проверять их надо строкой:
 * jsdom в проекте нет, а числовую проверку оси даёт e2e (getComputedStyle).
 *
 * Второй инвариант — буква не вращается никогда — лежит в
 * `components/layout/__tests__/brandMark.test.tsx`. Здесь только слои.
 *
 * Знак один (`chosenMark.ts`), поэтому «все варианты каталога» заменены одним
 * правилом: у каждой ленты своя группа, у встречной — обратное направление.
 */

function render(spec: MarkSpec = CHOSEN_MARK, motion: 'auto' | 'never' | 'hover' = 'auto'): string {
  return renderToStaticMarkup(<OrichalcLogosLogo spec={spec} motion={motion} />);
}

/** Открывающие теги групп слоёв в порядке появления. */
function groupTags(markup: string): string[] {
  return [...markup.matchAll(/<g [^>]*data-testid="brand-mark-ring-group"[^>]*>/g)].map(
    match => match[0]
  );
}

/** Знак с серпом: у выбранного знака его нет, а правило заливки проверить надо. */
const SHEEN_SPEC: MarkSpec = {
  id: 0,
  name: 'серп',
  layers: [
    {
      kind: 'ribbons',
      turns: 'static',
      ribbons: [
        { radius: 40, thickness: 8, from: -120, to: -60, ramp: 'light' },
        { radius: 34, thickness: 5, from: 20, to: 70, ramp: 'sheen' },
      ],
    },
  ],
  letter: { form: 'whole', stance: 14, weight: 6, apex: 'sharp' },
};

describe('ось вращения знака', () => {
  it('вращает каждый слой вокруг центра холста, а не вокруг 0 0', () => {
    const tags = groupTags(render());

    expect(tags).toHaveLength(CHOSEN_MARK.layers.length);
    for (const tag of tags) {
      expect(tag).toContain('transform-box:view-box');
      expect(tag).toContain('transform-origin:50% 50%');
    }
  });

  it('даёт встречной ленте обратное направление, но ту же ось', () => {
    const tags = groupTags(render());

    expect(tags).toHaveLength(2);
    expect(tags[0]).not.toContain('animation-direction:reverse');
    expect(tags[1]).toContain('animation-direction:reverse');
    for (const tag of tags) expect(tag).toContain('transform-origin:50% 50%');
  });

  it('не ставит анимацию, когда просят статичную позу', () => {
    const markup = render(CHOSEN_MARK, 'never');

    expect(markup).not.toContain('animate-spin');
    // Ось остаётся в разметке: она свойство слоя, а не анимации.
    for (const tag of groupTags(markup)) expect(tag).toContain('transform-box:view-box');
  });

  it('включает вращение наведением, а не сразу', () => {
    const markup = render(CHOSEN_MARK, 'hover');

    expect(markup).toContain('group-hover:animate-spin-slow');
    expect(markup).toContain('group-hover:animate-spin-mid');
    // Ни одного безусловного `animate-spin` в классе: знак в списке книг не
    // обязан тратить кадры на пустом месте.
    expect(markup).not.toMatch(/class="(?:[^"]*\s)?animate-spin/);
  });

  it('держит скорость по самой быстрой ленте', () => {
    expect(markMotion(CHOSEN_MARK)).toBe('mid');
  });
});

describe('заливки знака', () => {
  it('заливает серп цветом `--logo-hi`, а не градиентом', () => {
    const markup = render(SHEEN_SPEC);
    // Ищем по заливке, а не по порядку атрибутов: `d` и `fill` — свойства
    // одного тега, и перестановка в JSX не должна ронять проверку цвета.
    const sheenPaths = [...markup.matchAll(/<path\b[^>]*>/g)]
      .map(match => match[0])
      .filter(tag => tag.includes('fill="hsl(var(--logo-hi))"'));

    expect(sheenPaths.length).toBeGreaterThan(0);
    // У серпа нет стопов: `url(#…)` у самой ленты означал бы градиент.
    for (const path of sheenPaths) expect(path).not.toContain('url(#');
  });

  it('не плодит градиенты: их ровно по числу градиентных лент и ног', () => {
    const markup = render(CHOSEN_MARK);
    const gradientIds = [...markup.matchAll(/<linearGradient id="([^"]+)"/g)].map(
      match => match[1]
    );
    const references = [...markup.matchAll(/fill="url\(#([^)]+)\)"/g)].map(match => match[1]);

    // Две ленты кольца и две ноги буквы: у буквы свои градиенты, иначе «Л»
    // сливалась бы со светлой ступенью кольца.
    expect(gradientIds).toHaveLength(4);
    expect(new Set(gradientIds).size).toBe(gradientIds.length);
    for (const reference of references) expect(gradientIds).toContain(reference);
  });
});
