/**
 * Геометрия знака «ОЛ»: «О» — слои лент, «Л» — статичная буква.
 *
 * Почему числа, а не 48 компонентов: знак рисуется в трёх местах (шапка,
 * плитки каталога, иконка вкладки), а иконке вкладки нужна **строка** SVG, а не
 * разметка React. Поэтому рисунок описан `MarkSpec`, а из него строятся выводы:
 * `buildMark` — фигуры для `OrichalcLogosLogo` (разметка) и для `serialize.ts`
 * (строка для `<link rel="icon">`).
 *
 * Сетка `0 … 100`, центр (50, 50), внешний радиус 46. Слой (`LayerSpec`) — это
 * либо **секторы** (кольцо из 1–3 дуговых секторов с разрывом в точке наложения:
 * поверх разрыва лежит короткая светлая дуга `--logo-hi`, и видно, какая лента
 * проходит сверху), либо **ленты** (`RibbonLayerSpec`: дуга-полумесяц,
 * спираль, суженный конец, разрез, `over`-порядок). Ленты считает
 * `ribbonGeometry.ts` — здесь только типы и сборка: ленты — отдельный предмет
 * (своя математика и свои тесты), а не потому, что файл упирался в бюджет
 * `lint:size`.
 *
 * «Л» — два заполненных полигона с острой вершиной по центру вверху:
 * `stroke-linejoin: miter`, без скруглений и без перекладины. Буква не
 * вращается никогда — это её смысл в знаке.
 *
 * Почему рампы градиентов здесь, а не в рендере: стопы красит и разметка
 * (`hsl(var(--logo-5))`), и снимок для вкладки (разрешённые цвета). Порядок
 * стопов один и тот же, поэтому он живёт рядом с геометрией, а не в двух
 * копиях. `sheen` — не рампа-градиент: у серпа нет стопов, есть один цвет
 * (`--logo-hi`), поэтому в `RAMP_STOPS` его нет.
 *
 * У буквы **свои** рампы (`inkLight`/`inkDeep`): они читают
 * `--logo-ink-1 … --logo-ink-3`, а не рампу кольца. В светлой теме пара
 * глубокая, в тёмной — светлая, поэтому «Л» не сливается с одноимённой ступенью
 * кольца. Обе рампы — один и тот же набор из трёх токенов в обратном порядке:
 * «левая нога светлее правой» остаётся правилом знака, а не совпадением.
 */

import { MIN_INNER_RADIUS, MARK_CENTER, round, sector, xy } from './markPrimitives';
import { buildRibbonLayer } from './ribbonGeometry';

export { MARK_CENTER, MARK_GRID, MARK_VIEW, MIN_INNER_RADIUS, polar, round, sector } from './markPrimitives';

/** Внешний радиус кольца: 46 из 50 — поле 4% по краю холста. */
export const RING_OUTER_R = 46;

/**
 * Начертание буквы: `base` — обычная «Л», `large` — крупная (выше вершина,
 * ниже подошвы, меньше зазор до кольца).
 *
 * Это **данные варианта**, а не второй способ рисования: `buildLetter` тот же,
 * меняются три числа. Крупную букву нельзя сделать одной правкой зазора:
 * `buildLetter` вписывает её в `innerRadius`, поэтому крупные варианты идут
 * парой «начертание + тонкое кольцо» (или ленты с широким просветом).
 */
type LetterEmphasis = 'base' | 'large';

/** Три числа начертания: зазор до кольца, вершина, подошвы. */
export const LETTER_EMPHASIS: Record<
  LetterEmphasis,
  { margin: number; apexY: number; footY: number }
> = {
  base: { margin: 3.5, apexY: 32, footY: 72 },
  large: { margin: 1.5, apexY: 26, footY: 79 },
};

/** Зазор между носком ноги и внутренним кольцом обычного начертания (3–4%). */
export const LETTER_MARGIN = LETTER_EMPHASIS.base.margin;

/** Зазор выбранного начертания: у крупной «Л» он меньше, и буква крупнее. */
export function letterMargin(spec: LetterSpec): number {
  return LETTER_EMPHASIS[spec.emphasis ?? 'base'].margin;
}

/** Разрыв ленты в точке наложения, градусы. */
const SEAM_GAP_DEG = 5;

/** Полуширина светлого просвета поверх наложения, градусы. */
const HIGHLIGHT_HALF_DEG = 2.5;

/** Асимметрия: насколько точка наложения уехала с вертикальной оси, градусы. */
const OFFSET_DEG = 26;

/** Направление света: верхний правый угол → нижний левый. */
export const LIGHT_FROM = { x: 96, y: 4 } as const;
export const LIGHT_TO = { x: 4, y: 96 } as const;

/**
 * Скорость вращения слоя. `static` — класс анимации не ставится вовсе;
 * `slow60` / `slow120` / `slow180` — медленные ступени: их даёт переключатель
 * скорости в настройках и (как пример) данные отдельного варианта.
 */
export type MarkMotion = 'static' | 'mid' | 'slow' | 'slow60' | 'slow120' | 'slow180';

/** Секунды на оборот: единственное место, где скорость превращается в число. */
export const MOTION_SECONDS: Record<Exclude<MarkMotion, 'static'>, number> = {
  mid: 12,
  slow: 18,
  slow60: 60,
  slow120: 120,
  slow180: 180,
};

/** Выбор пользователя: `auto` — скорость из спецификации варианта. */
export type MarkMotionChoice = MarkMotion | 'auto';

/** Форма буквы: целая «Л» или сборная — две ноги с зазором в вершине. */
type LetterForm = 'whole' | 'compound';

/**
 * Рампа ленты: `light` — верхне-правая (ловит свет), `deep` — нижне-левая,
 * `sheen` — серп (`--logo-hi`, один цвет без стопов), `inkLight` / `inkDeep` —
 * рампы буквы (читают `--logo-ink-1 … --logo-ink-3`).
 */
type Ramp = 'light' | 'deep' | 'sheen' | 'inkLight' | 'inkDeep';

/** Рампы, которые разворачиваются в градиент: у `sheen` стопов нет. */
export type GradientRamp = 'light' | 'deep' | 'inkLight' | 'inkDeep';

/** Рампы буквы: `token` у них — индекс в `--logo-ink-1 … --logo-ink-3`. */
type InkRamp = 'inkLight' | 'inkDeep';

/** Рампа читает токены буквы, а не кольца. */
export function isInkRamp(ramp: Ramp): ramp is InkRamp {
  return ramp === 'inkLight' || ramp === 'inkDeep';
}

/**
 * Стопы рампы: `token` у кольца — 0…5 (`--logo-1 … --logo-6`), у буквы — 0…2
 * (`--logo-ink-1 … --logo-ink-3`). Отдельные числа, а не имена токенов:
 * сериализатор подставляет готовые цвета, рендер — переменные.
 */
export const RAMP_STOPS: Record<
  GradientRamp,
  ReadonlyArray<{ token: number; offset: number }>
> = {
  light: [
    { token: 5, offset: 0 },
    { token: 4, offset: 0.45 },
    { token: 3, offset: 1 },
  ],
  deep: [
    { token: 2, offset: 0 },
    { token: 1, offset: 0.5 },
    { token: 0, offset: 1 },
  ],
  // Левая нога: от светлого конца пары к глубокому.
  inkLight: [
    { token: 2, offset: 0 },
    { token: 1, offset: 0.55 },
    { token: 0, offset: 1 },
  ],
  // Правая нога: тот же набор в обратном порядке — темнее левой.
  inkDeep: [
    { token: 0, offset: 0 },
    { token: 1, offset: 0.55 },
    { token: 2, offset: 1 },
  ],
};

/**
 * Цвет стопа в разметке. Один резолвер на обе семьи рамп: иначе имя переменной
 * пришлось бы собирать в двух местах и «токен забыли» ловилось бы глазами.
 */
export function rampColorVar(ramp: GradientRamp, token: number): string {
  return isInkRamp(ramp)
    ? `hsl(var(--logo-ink-${token + 1}))`
    : `hsl(var(--logo-${token + 1}))`;
}

/** Слой-кольцо: плетение, толщина, скорость и — у вложенных — радиус и встречный ход. */
export interface SectorLayerSpec {
  kind: 'sectors';
  /** Сколько лент в кольце: 2 — «коса», 3 — «тройная». */
  bands: 1 | 2 | 3;
  /** `mirror` — наложения на вертикальной оси, `offset` — повёрнуты на 26°. */
  weave: 'mirror' | 'offset';
  /** Толщина ленты в единицах сетки (13–15). */
  thickness: number;
  turns: MarkMotion;
  /** Встречное вращение: у вложенных слоёв ход противоположный. */
  reverse?: boolean;
  /** Внешний радиус кольца; без поля — `RING_OUTER_R`. */
  radius?: number;
}

/**
 * Лента: дуга с собственными радиусом и толщиной на концах.
 *
 * Это и есть «сложная геометрия» каталога: `radiusTo` закручивает ленту в
 * спираль, `thicknessTo` сводит конец на нет, `from`/`to` (можно больше 360)
 * задают длину дуги, `over` кладёт ленту поверх соседних этого же слоя.
 */
export interface RibbonSpec {
  /** Осевой радиус в начале. */
  radius: number;
  /** Осевой радиус в конце: спираль. */
  radiusTo?: number;
  /** Толщина в начале. */
  thickness: number;
  /** Толщина в конце: сужение (taper). */
  thicknessTo?: number;
  /** Градусы: 0° — вправо, дальше по часовой. */
  from: number;
  /** Конец дуги; может быть больше 360 — тогда лента делает виток. */
  to: number;
  ramp: Ramp;
  /** Поверх соседних лент этого слоя: переплетение, а не «внахлёст». */
  over?: boolean;
}

/** Слой-ленты: любая сложная фигура каталога — это набор лент. */
export interface RibbonLayerSpec {
  kind: 'ribbons';
  ribbons: RibbonSpec[];
  turns: MarkMotion;
  reverse?: boolean;
}

type LayerSpec = SectorLayerSpec | RibbonLayerSpec;

/** Буква: форма, разлёт ног, толщина, вершина и начертание. */
export interface LetterSpec {
  form: LetterForm;
  /** Разлёт ног от центра, единицы сетки. */
  stance: number;
  /** Толщина ноги, единицы сетки. */
  weight: number;
  apex: 'sharp';
  /** Начертание: без поля — обычное. Крупное требует тонкого кольца. */
  emphasis?: LetterEmphasis;
}

/** Один вариант каталога: номер — слот, `name` — что именно нарисовано. */
export interface MarkSpec {
  id: number;
  name: string;
  layers: LayerSpec[];
  letter: LetterSpec;
}

/** Лента или нога: путь и рампа, которой он красится. */
export interface Band {
  d: string;
  ramp: Ramp;
}

/** Готовый слой: группы вращаются независимо, поэтому и собираются отдельно. */
export interface LayerGeometry {
  bands: Band[];
  /** Светлые просветы поверх наложений — `--logo-hi` (только у секторов). */
  highlights: string[];
  turns: MarkMotion;
  reverse: boolean;
  radius: number;
  innerRadius: number;
}

/** Готовая буква: две ноги и все вершины (по ним проверяются инварианты). */
interface LetterGeometry {
  legs: Band[];
  points: Array<{ x: number; y: number }>;
}

export interface MarkGeometry {
  layers: LayerGeometry[];
  letter: LetterGeometry;
}

/** Опции сборки: утолщение, просветы и серп гасятся только для иконки вкладки. */
export interface BuildOptions {
  /** Множитель толщины лент: на 16px каталожная толщина гаснет. */
  thicknessScale?: number;
  /** Рисовать ли светлые просветы (на 16px они превращаются в пыль). */
  highlights?: boolean;
  /** Рисовать ли белый серп `sheen` (на 16px он тоже пыль). */
  sheen?: boolean;
  /** Шаг сэмплирования дуг, градусы: у иконки вкладки грубее — короче data-URI. */
  stepDeg?: number;
}

/** Кольцо: ленты с разрывом на наложении плюс светлые просветы поверх швов. */
export function buildSectorLayer(
  spec: SectorLayerSpec,
  options: BuildOptions = {}
): LayerGeometry {
  const radius = spec.radius ?? RING_OUTER_R;
  // Внутренний радиус не может провалиться в букву: минимум 12 единиц.
  const thickness = Math.min(
    Math.max(spec.thickness * (options.thicknessScale ?? 1), 3),
    radius - MIN_INNER_RADIUS
  );
  const innerRadius = round(radius - thickness);
  const step = 360 / spec.bands;
  const base = -90 + (spec.weave === 'offset' ? OFFSET_DEG : 0);

  const bands: Band[] = [];
  for (let index = 0; index < spec.bands; index += 1) {
    const from = base + index * step + SEAM_GAP_DEG / 2;
    const to = base + (index + 1) * step - SEAM_GAP_DEG / 2;
    bands.push({
      d: sector(radius, innerRadius, from, to),
      ramp: index % 2 === 0 ? 'light' : 'deep',
    });
  }

  const highlights: string[] = [];
  if (options.highlights !== false) {
    for (let index = 0; index < spec.bands; index += 1) {
      const seam = base + index * step;
      highlights.push(
        sector(radius - 0.6, innerRadius + 0.6, seam - HIGHLIGHT_HALF_DEG, seam + HIGHLIGHT_HALF_DEG)
      );
    }
  }

  return { bands, highlights, turns: spec.turns, reverse: spec.reverse ?? false, radius, innerRadius };
}

/** Слой по спецификации: форма выбирает сборщик, остальное одинаково. */
function buildLayer(spec: LayerSpec, options: BuildOptions = {}): LayerGeometry {
  return spec.kind === 'ribbons' ? buildRibbonLayer(spec, options) : buildSectorLayer(spec, options);
}

/** Нога «Л»: замкнутый полигон от вершины к подошве и обратно по толщине. */
const triangle = (
  apex: { x: number; y: number },
  outer: { x: number; y: number },
  inner: { x: number; y: number }
): string => `M${xy(apex)}L${xy(outer)}L${xy(inner)}Z`;

/**
 * Буква: острая вершина по центру, прямые ноги, левая светлее правой.
 *
 * Сборная «Л» — две ноги, разведённые в вершине: зазор вверху читается как
 * «собрано из двух», при этом подошвы стоят на тех же местах, что у целой.
 *
 * Если слоёв два и внутренний тесный, буква **равномерно** уменьшается вокруг
 * центра — иначе её носки залезли бы под ленту. Масштаб общий, поэтому форма
 * не искажается.
 */
function buildLetter(spec: LetterSpec, innerRadius: number): LetterGeometry {
  const stance = spec.stance;
  const weight = Math.max(3, spec.weight);
  const emphasis = LETTER_EMPHASIS[spec.emphasis ?? 'base'];
  const apexY = emphasis.apexY;
  const footY = emphasis.footY;
  const allowed = innerRadius - emphasis.margin;

  const shift = spec.form === 'compound' ? weight / 2 + 1.6 : 0;
  const leftApex = { x: MARK_CENTER - shift, y: apexY };
  const rightApex = { x: MARK_CENTER + shift, y: apexY };
  const points = [
    leftApex,
    { x: MARK_CENTER - stance, y: footY },
    { x: MARK_CENTER - stance + weight, y: footY },
    rightApex,
    { x: MARK_CENTER + stance, y: footY },
    { x: MARK_CENTER + stance - weight, y: footY },
  ];

  const furthest = points.reduce(
    (max, point) => Math.max(max, Math.hypot(point.x - MARK_CENTER, point.y - MARK_CENTER)),
    0
  );
  const scale = furthest > allowed ? allowed / furthest : 1;
  const placed = points.map(point => ({
    x: round(MARK_CENTER + (point.x - MARK_CENTER) * scale),
    y: round(MARK_CENTER + (point.y - MARK_CENTER) * scale),
  }));

  return {
    points: placed,
    legs: [
      // Ноги красятся парой буквы, а не рампой кольца: левая светлее правой.
      { d: triangle(placed[0], placed[1], placed[2]), ramp: 'inkLight' },
      { d: triangle(placed[3], placed[4], placed[5]), ramp: 'inkDeep' },
    ],
  };
}

/**
 * Знак целиком: слои и буква. Внутренний радиус буквы — самый тесный из слоёв:
 * у вложенных пар буква обязана поместиться во внутренний.
 */
export function buildMark(spec: MarkSpec, options: BuildOptions = {}): MarkGeometry {
  const layers = spec.layers.map(layer => buildLayer(layer, options));
  const innerRadius = layers.reduce(
    (min, layer) => Math.min(min, layer.innerRadius),
    RING_OUTER_R
  );
  return { layers, letter: buildLetter(spec.letter, innerRadius) };
}

/**
 * Скорость словами — для бейджа плитки, статус-строки и e2e: значок вращения
 * плюс секунды. Один источник на весь интерфейс: карта бейджей в компоненте
 * разошлась бы с этим текстом на первой же новой ступени.
 */
export function motionLabel(motion: MarkMotion): string {
  return motion === 'static' ? 'статично' : `↻ ${MOTION_SECONDS[motion]} с`;
}

/** Самая быстрая скорость в знаке: по ней подписывается плитка каталога. */
export function markMotion(spec: MarkSpec): MarkMotion {
  let fastest: MarkMotion = 'static';
  let seconds = Number.POSITIVE_INFINITY;
  for (const layer of spec.layers) {
    if (layer.turns === 'static') continue;
    const layerSeconds = MOTION_SECONDS[layer.turns];
    if (layerSeconds < seconds) {
      seconds = layerSeconds;
      fastest = layer.turns;
    }
  }
  return fastest;
}

/**
 * Скорость знака с учётом выбора пользователя: `auto` — как задумано в
 * спецификации варианта, иначе выбранная ступень для всех слоёв сразу.
 *
 * Переключатель не дублирует данные: `turns` в слоях остаётся (12 / 18 /
 * статика), а ступени 60/120/180 с приходят только отсюда — иначе каталог
 * пришлось бы повторять 64 знака на каждую скорость.
 */
export function resolveMarkMotion(
  spec: MarkSpec,
  override: MarkMotionChoice = 'auto'
): MarkMotion {
  return override === 'auto' ? markMotion(spec) : override;
}

/** Скорость одного слоя: `auto` — его собственная, иначе — выбранная. */
export function resolveLayerMotion(
  turns: MarkMotion,
  override: MarkMotionChoice = 'auto'
): MarkMotion {
  return override === 'auto' ? turns : override;
}
