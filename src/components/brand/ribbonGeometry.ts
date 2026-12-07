/**
 * Ленты знака: дуги с радиусом и толщиной на концах.
 *
 * Зачем отдельный файл: сектор (`markGeometry.ts`) — это кольцевой сегмент с
 * постоянной толщиной, и на нём нельзя нарисовать ни серп, ни спираль, ни
 * сужающийся конец. Лента описывается двумя радиусами и двумя толщинами и
 * сэмплируется в замкнутый полигон: внешняя полилиния вперёд, внутренняя назад,
 * `Z`. Так один примитив закрывает восемь семейств каталога.
 *
 * Порядок заливки — часть рисунка: ленты с `over` кладутся последними, поэтому
 * переплетение читается без масок и без `clipPath`.
 *
 * Импорт из `markGeometry` — **только типы** (`import type` стирается при
 * сборке), поэтому цикла «геометрия ↔ ленты» нет.
 */
import type {
  Band,
  BuildOptions,
  LayerGeometry,
  RibbonLayerSpec,
  RibbonSpec,
} from './markGeometry';
import { MIN_INNER_RADIUS, polar, round } from './markPrimitives';

/** Шаг сэмплирования по умолчанию: 6° — дуга гладкая, строка ещё короткая. */
const DEFAULT_STEP_DEG = 6;

/** Толщина не может стать нулём: путь выродился бы в линию без площади. */
const MIN_THICKNESS = 0.6;

/** Радиус ленты в точке `t` отрезка `0…1`: прямая между концами (спираль). */
const radiusAt = (ribbon: RibbonSpec, t: number): number =>
  ribbon.radius + ((ribbon.radiusTo ?? ribbon.radius) - ribbon.radius) * t;

/** Толщина ленты в точке `t`: сужение к концу, если задано `thicknessTo`. */
const thicknessAt = (ribbon: RibbonSpec, t: number): number =>
  Math.max(
    MIN_THICKNESS,
    ribbon.thickness + ((ribbon.thicknessTo ?? ribbon.thickness) - ribbon.thickness) * t
  );

/** Внешний край ленты: осевой радиус плюс половина толщины. */
function ribbonOuterRadius(ribbon: RibbonSpec): number {
  return Math.max(radiusAt(ribbon, 0) + thicknessAt(ribbon, 0) / 2, radiusAt(ribbon, 1) + thicknessAt(ribbon, 1) / 2);
}

/** Внутренний край ленты: осевой радиус минус половина толщины (у самого узкого места). */
function ribbonInnerRadius(ribbon: RibbonSpec): number {
  const near = radiusAt(ribbon, 0) - thicknessAt(ribbon, 0) / 2;
  const far = radiusAt(ribbon, 1) - thicknessAt(ribbon, 1) / 2;
  return Math.min(near, far);
}

/**
 * Замкнутый полигон ленты: внешняя полилиния вперёд по дуге и внутренняя назад.
 * `steps` считается от длины дуги, поэтому короткая засечка в 24° не тратит
 * шесть точек, а виток в 360° получает их с запасом.
 */
function ribbonPath(ribbon: RibbonSpec, stepDeg: number): string {
  const span = Math.abs(ribbon.to - ribbon.from);
  const steps = Math.max(2, Math.ceil(span / stepDeg));
  const outer: string[] = [];
  const inner: string[] = [];

  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps;
    const deg = ribbon.from + (ribbon.to - ribbon.from) * t;
    const radius = radiusAt(ribbon, t);
    const half = thicknessAt(ribbon, t) / 2;
    const outerPoint = polar(radius + half, deg);
    const innerPoint = polar(radius - half, deg);
    outer.push(`${outerPoint.x} ${outerPoint.y}`);
    inner.push(`${innerPoint.x} ${innerPoint.y}`);
  }

  return `M${outer.join('L')}L${inner.reverse().join('L')}Z`;
}

/**
 * Слой из лент: `under` рисуются сначала, `over` — последними, поверх соседей.
 * Просветов у слоя нет (их роль играет порядок наложения), белый серп — это
 * лента с рампой `sheen`.
 */
export function buildRibbonLayer(spec: RibbonLayerSpec, options: BuildOptions = {}): LayerGeometry {
  const stepDeg = options.stepDeg ?? DEFAULT_STEP_DEG;
  const visible =
    options.sheen === false ? spec.ribbons.filter(ribbon => ribbon.ramp !== 'sheen') : spec.ribbons;

  // Порядок — часть рисунка: сначала «под», потом «поверх».
  const ordered = [
    ...visible.filter(ribbon => !ribbon.over),
    ...visible.filter(ribbon => ribbon.over),
  ];

  const bands: Band[] = ordered.map(ribbon => ({
    d: ribbonPath(ribbon, stepDeg),
    ramp: ribbon.ramp,
  }));

  const radius = visible.length
    ? round(Math.max(...visible.map(ribbonOuterRadius)))
    : MIN_INNER_RADIUS;
  // Тот же предохранитель, что у секторов: буква не проваливается в центр.
  const innerRadius = Math.max(
    MIN_INNER_RADIUS,
    round(Math.min(...visible.map(ribbonInnerRadius), radius))
  );

  return {
    bands,
    highlights: [],
    turns: spec.turns,
    reverse: spec.reverse ?? false,
    radius,
    innerRadius,
  };
}
