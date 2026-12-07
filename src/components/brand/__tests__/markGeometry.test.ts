import { describe, expect, it } from 'vitest';
import { CHOSEN_MARK, CHOSEN_MARK_TURNS } from '../chosenMark';
import {
  LETTER_EMPHASIS,
  LETTER_MARGIN,
  MARK_CENTER,
  MIN_INNER_RADIUS,
  MOTION_SECONDS,
  RING_OUTER_R,
  buildMark,
  buildSectorLayer,
  letterMargin,
  markMotion,
  motionLabel,
  resolveLayerMotion,
  resolveMarkMotion,
  type LetterSpec,
  type MarkSpec,
  type RibbonSpec,
  type SectorLayerSpec,
} from '../markGeometry';
import { buildRibbonLayer } from '../ribbonGeometry';

/**
 * Геометрия знака — числа, поэтому и проверяется как числа.
 *
 * Каталог из 64 вариантов удалён: выбор сделан, и знак живёт одной
 * спецификацией (`chosenMark.ts`). Поэтому вопрос теста не «все ли варианты
 * целы», а «цел ли тот, который рисуется везде»:
 *
 * (1) **«Л»** — острая вершина строго по центру, симметричные ноги, подошвы
 *     ниже вершины и зазор до внутреннего слоя из начертания, а не из
 *     константы; буква красится парой `ink`, не рампой кольца;
 * (2) **слои** не выходят за холст и не проваливаются в центр;
 * (3) **скорость** знака складывается из слоёв, а выбранная ступень
 *     применяется ко всем слоям сразу — и не отменяет встречный ход;
 * (4) **примитивы лент** ведут себя как обещано: `over` лежит последним,
 *     спираль закручивается монотонно, суженный конец тоньше начала;
 * (5) **в путях нет мусора**: `NaN` в `d` рисует пустоту без ошибки в консоли.
 */

const distance = (point: { x: number; y: number }): number =>
  Math.hypot(point.x - MARK_CENTER, point.y - MARK_CENTER);

const distanceBetween = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

/** Точки пути: `M x y L x y … Z`. */
function pathPoints(d: string): Array<{ x: number; y: number }> {
  const numbers = d
    .replace(/[MLZ]/g, ' ')
    .trim()
    .split(/\s+/)
    .map(Number);
  if (numbers.length % 2 !== 0) throw new Error(`путь без пар координат: ${d}`);
  const points: Array<{ x: number; y: number }> = [];
  for (let index = 0; index < numbers.length; index += 2) {
    points.push({ x: numbers[index], y: numbers[index + 1] });
  }
  return points;
}

/** Полигон ленты: внешняя полилиния вперёд, внутренняя назад — длина чётная. */
function ribbonWidths(d: string): number[] {
  const points = pathPoints(d);
  const half = points.length / 2;
  return Array.from({ length: half }, (_, index) =>
    distanceBetween(points[index], points[points.length - 1 - index])
  );
}

/** Первая точка пути (`M x y`) — начало сектора, то есть точка наложения. */
function firstPoint(d: string): { x: number; y: number } {
  const match = d.match(/^M(-?[\d.]+) (-?[\d.]+)/);
  if (!match) throw new Error(`путь без M: ${d}`);
  return { x: Number(match[1]), y: Number(match[2]) };
}

/** Путь одной ленты, посчитанный тем же сборщиком: так сверяется только порядок. */
const ribbonPath = (ribbon: RibbonSpec): string =>
  buildRibbonLayer({ kind: 'ribbons', turns: 'static', ribbons: [ribbon] }).bands[0].d;

const SPEC: RibbonSpec = { radius: 40, thickness: 8, from: -120, to: -60, ramp: 'light' };

const RING: SectorLayerSpec = {
  kind: 'sectors',
  bands: 2,
  weave: 'mirror',
  thickness: 11,
  turns: 'slow',
};

const specWith = (layer: MarkSpec['layers'][number], letter = CHOSEN_MARK.letter): MarkSpec => ({
  id: 0,
  name: 'тест',
  layers: [layer],
  letter,
});

describe('выбранный знак', () => {
  it('две ленты и никакого кольца из секторов', () => {
    expect(CHOSEN_MARK.layers.map(layer => layer.kind)).toEqual(['ribbons', 'ribbons']);
    for (const layer of CHOSEN_MARK.layers) {
      if (layer.kind !== 'ribbons') throw new Error('слой должен быть лентами');
      expect(layer.ribbons.length, CHOSEN_MARK.name).toBeGreaterThan(0);
    }
  });

  it('встречная лента идёт в обратную сторону и с собственной скоростью', () => {
    const [outer, counter] = CHOSEN_MARK.layers;
    expect(outer.turns).toBe('slow');
    expect(counter.turns).toBe('mid');
    expect(outer.reverse ?? false).toBe(false);
    expect(counter.reverse).toBe(true);
  });

  it('называет знак по-русски: подпись есть и она одна', () => {
    expect(CHOSEN_MARK.name.length).toBeGreaterThan(0);
    expect(CHOSEN_MARK.id).toBeGreaterThan(0);
  });

  it('держит ленты в холсте и вне центра', () => {
    for (const layer of buildMark(CHOSEN_MARK).layers) {
      expect(layer.radius, CHOSEN_MARK.name).toBeLessThanOrEqual(RING_OUTER_R + 0.01);
      expect(layer.innerRadius, CHOSEN_MARK.name).toBeGreaterThanOrEqual(MIN_INNER_RADIUS);
      expect(layer.innerRadius, CHOSEN_MARK.name).toBeLessThan(layer.radius);
    }
  });

  it('рисует «Л» целой: вершина по центру, ноги симметричны, подошвы ниже вершины', () => {
    const { points } = buildMark(CHOSEN_MARK).letter;
    const minY = Math.min(...points.map(point => point.y));
    const apexes = points.filter(point => point.y === minY);

    expect(apexes).toHaveLength(2);
    // Целая «Л»: обе вершины в одной точке оси, сборная развела бы их.
    for (const apex of apexes) expect(apex.x).toBe(MARK_CENTER);

    const minX = Math.min(...points.map(point => point.x));
    const maxX = Math.max(...points.map(point => point.x));
    expect(MARK_CENTER - minX).toBeCloseTo(maxX - MARK_CENTER, 1);
    expect(Math.max(...points.map(point => point.y))).toBeGreaterThan(minY);
  });

  it('не вылезает под ленты: зазор берётся из начертания', () => {
    const { layers, letter } = buildMark(CHOSEN_MARK);
    const innerRadius = Math.min(...layers.map(layer => layer.innerRadius));
    const furthest = Math.max(...letter.points.map(distance));

    expect(furthest).toBeLessThanOrEqual(innerRadius - letterMargin(CHOSEN_MARK.letter) + 0.01);
    expect(LETTER_MARGIN).toBe(LETTER_EMPHASIS.base.margin);
  });

  it('красит ноги парой `ink`: левая светлее правой, не рампой кольца', () => {
    expect(buildMark(CHOSEN_MARK).letter.legs.map(leg => leg.ramp)).toEqual([
      'inkLight',
      'inkDeep',
    ]);
  });

  it('не оставляет мусора в путях', () => {
    const { layers, letter } = buildMark(CHOSEN_MARK);
    const paths = [
      ...layers.flatMap(layer => [...layer.bands.map(band => band.d), ...layer.highlights]),
      ...letter.legs.map(leg => leg.d),
    ];

    expect(paths.length).toBeGreaterThan(0);
    for (const d of paths) {
      expect(d).not.toMatch(/NaN|undefined|Infinity/);
      expect(d).not.toMatch(/[<>"']/);
      expect(d.startsWith('M')).toBe(true);
    }
  });
});

describe('скорость знака', () => {
  it('берёт самую быструю ступень слоёв', () => {
    // Внешняя лента — 18 с, встречная — 12 с: знак показывает 12.
    expect(markMotion(CHOSEN_MARK)).toBe('mid');
    expect(resolveMarkMotion(CHOSEN_MARK)).toBe('mid');
  });

  it('применяет выбранную ступень ко всем слоям сразу', () => {
    for (const choice of ['mid', 'slow60', 'slow120', 'slow180', 'static'] as const) {
      expect(resolveMarkMotion(CHOSEN_MARK, choice), choice).toBe(choice);
      expect(resolveLayerMotion('slow', choice), choice).toBe(choice);
    }
  });

  it('не отменяет встречный ход: скорость и направление — разные оси', () => {
    const layers = buildMark(CHOSEN_MARK).layers;
    expect(layers[1].turns).toBe('mid');
    expect(layers[1].reverse).toBe(true);
    expect(resolveLayerMotion(layers[1].turns, 'slow180')).toBe('slow180');
  });

  it('оставляет знак статичным, если все слои статичны', () => {
    expect(markMotion(specWith({ kind: 'ribbons', ribbons: [SPEC], turns: 'static' }))).toBe(
      'static'
    );
  });

  it('подписывает ступень секундами, а не словом', () => {
    expect(motionLabel('static')).toBe('статично');
    expect(motionLabel('mid')).toBe('↻ 12 с');
    expect(motionLabel('slow')).toBe('↻ 18 с');
    expect(motionLabel('slow60')).toBe('↻ 60 с');
    expect(motionLabel('slow120')).toBe('↻ 120 с');
    expect(motionLabel('slow180')).toBe('↻ 180 с');
    expect(MOTION_SECONDS.mid).toBe(12);
    expect(CHOSEN_MARK_TURNS).toBe('mid');
  });
});

describe('лента', () => {
  it('кладёт `over`-ленты последними: переплетение — это порядок заливки', () => {
    const under: RibbonSpec = { ...SPEC, from: 0, to: 40 };
    const over: RibbonSpec = { ...SPEC, from: 180, to: 220, over: true };
    const built = buildRibbonLayer({
      kind: 'ribbons',
      turns: 'static',
      ribbons: [over, under],
    });

    expect(built.bands.map(band => band.d)).toEqual([ribbonPath(under), ribbonPath(over)]);
  });

  it('закручивает спираль монотонно: радиус падает от начала к концу', () => {
    const spiral: RibbonSpec = { ...SPEC, radius: 42, radiusTo: 20, from: -90, to: 270 };
    const points = pathPoints(ribbonPath(spiral));
    const radii = points.slice(0, points.length / 2).map(distance);

    expect(radii.length).toBeGreaterThan(2);
    for (let index = 1; index < radii.length; index += 1) {
      expect(radii[index]).toBeLessThanOrEqual(radii[index - 1] + 0.02);
    }
  });

  it('сужает конец ленты: толщина на конце меньше, чем в начале', () => {
    const tapered: RibbonSpec = { ...SPEC, thickness: 12, thicknessTo: 3 };
    const widths = ribbonWidths(ribbonPath(tapered));

    expect(widths[widths.length - 1]).toBeLessThan(widths[0]);
  });

  it('гасит белый серп по запросу (снимок для вкладки)', () => {
    const sheen: RibbonSpec = { ...SPEC, ramp: 'sheen' };
    const layer = { kind: 'ribbons' as const, turns: 'static' as const, ribbons: [SPEC, sheen] };

    expect(buildRibbonLayer(layer).bands).toHaveLength(2);
    expect(buildRibbonLayer(layer, { sheen: false }).bands).toHaveLength(1);
  });

  it('держит внутренний радиус ленты над центром', () => {
    const thin: RibbonSpec = { ...SPEC, radius: 30, thickness: 40 };
    expect(buildRibbonLayer({ kind: 'ribbons', turns: 'static', ribbons: [thin] }).innerRadius)
      .toBeGreaterThanOrEqual(MIN_INNER_RADIUS);
  });
});

describe('сектор', () => {
  it('ставит наложения симметричного плетения на ось, сдвинутого — нет', () => {
    const mirror = Math.abs(firstPoint(buildSectorLayer(RING).bands[0].d).x - MARK_CENTER);
    const offset = Math.abs(
      firstPoint(buildSectorLayer({ ...RING, weave: 'offset' }).bands[0].d).x - MARK_CENTER
    );

    expect(mirror).toBeLessThan(4);
    expect(offset).toBeGreaterThan(10);
  });

  it('рисует по просвету на каждую ленту и гасит их по запросу', () => {
    const built = buildSectorLayer(RING);
    expect(built.bands).toHaveLength(2);
    expect(built.highlights).toHaveLength(built.bands.length);
    expect(buildSectorLayer(RING, { highlights: false }).highlights).toHaveLength(0);
  });

  it('держит толщину сектора в разумных пределах: не нить и не диск', () => {
    const layer = buildSectorLayer(RING);
    const thickness = layer.radius - layer.innerRadius;
    expect(thickness).toBeGreaterThanOrEqual(10);
    expect(layer.innerRadius).toBeLessThan(layer.radius);
  });
});

describe('начертание буквы', () => {
  it('делает крупную «Л» крупнее при том же кольце', () => {
    const base: LetterSpec = { form: 'whole', stance: 16, weight: 7, apex: 'sharp' };
    const large: LetterSpec = { ...base, emphasis: 'large' };
    const height = (letter: LetterSpec): number => {
      const { points } = buildMark(specWith(RING, letter)).letter;
      return Math.max(...points.map(point => point.y)) - Math.min(...points.map(point => point.y));
    };

    // Кольцо одно и то же: разница только в начертании, и она видна числом.
    expect(height(large)).toBeGreaterThan(height(base));
    expect(letterMargin(large)).toBeLessThan(letterMargin(base));
  });

  it('разводит ноги сборной «Л» только в вершине', () => {
    const whole = buildMark(specWith(RING, { ...CHOSEN_MARK.letter })).letter.points;
    const compound = buildMark(
      specWith(RING, { ...CHOSEN_MARK.letter, form: 'compound' })
    ).letter.points;
    const apexGap = (points: Array<{ x: number; y: number }>): number => {
      const minY = Math.min(...points.map(point => point.y));
      const [left, right] = points.filter(point => point.y === minY);
      return Math.abs(right.x - left.x);
    };

    expect(apexGap(whole)).toBe(0);
    expect(apexGap(compound)).toBeGreaterThan(0);
  });
});
