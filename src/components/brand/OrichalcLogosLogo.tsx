import React, { useId } from 'react';
import { cn } from '@/lib/utils';
import {
  LIGHT_FROM,
  LIGHT_TO,
  MARK_VIEW,
  RAMP_STOPS,
  buildMark,
  rampColorVar,
  resolveLayerMotion,
  type GradientRamp,
  type MarkGeometry,
  type MarkMotion,
  type MarkMotionChoice,
  type MarkSpec,
} from './markGeometry';

/**
 * Знак «ОЛ» в разметке: слои лент вращаются, буква стоит.
 *
 * Почему два `<svg>`, а не один: ленты живут в своей анимации, буква — в
 * статичной позе, и вращать её запрещено (инвариант знака, e2e его проверяет).
 * Два слоя дают это без вычисления обратного преобразования: первый слой —
 * `absolute inset-0` со слоями лент, второй — над ним, только с буквой. Оба в
 * одной сетке `0 0 100`, поэтому буква стоит точно там, где её положила геометрия
 * (её поперечник ~62 % диаметра кольца — свойство координат, а не размера блока).
 *
 * **Ось вращения — центр холста.** У SVG-группы `transform-origin` по умолчанию
 * `0 0`, поэтому без явного стиля кольцо описывало бы круг вокруг левого
 * верхнего угла `viewBox`. `transform-box: view-box` считает проценты от
 * ближайшего SVG-вьюпорта (наши `0 0 100 100`), а не от собственного bbox:
 * у частичной дуги, спирали и полумесяца bbox смещён, и `fill-box` заставил бы
 * знак «вилять» по кругу. Отсюда `RING_PIVOT` — он же делает ось независимой от
 * размера: 16px во вкладке, 36px в шапке, 56px на заставке.
 *
 * Цвет — CSS-переменные (`--logo-1 … --logo-6`, `--logo-hi` и пара буквы
 * `--logo-ink-1 … --logo-ink-3`): inline SVG их видит, поэтому знак
 * перекрашивается темой сам и второго файла «для графита» нет. Серп (`sheen`) —
 * не градиент, а одна заливка `--logo-hi`.
 * Уникальные `id` градиентов делает `useId`: знак живёт в шапке, на заставке и в
 * диалогах одновременно, а повтор `id` перекрасил бы чужие ленты первым
 * градиентом документа.
 *
 * `motion`: `auto` — вращение по слоям знака, `never` — статичная поза (снимок
 * вкладки, снимок для og), `hover` — вращение включается наведением и фокусом
 * (`group`), иначе знак в списке книг тратит кадры на пустом месте. `turns` —
 * общая ступень скорости: `BrandMark` передаёт `CHOSEN_MARK_TURNS`, и она
 * применяется ко всем слоям сразу, не отменяя встречный ход.
 */
export type LogoMotion = 'auto' | 'never' | 'hover';

interface MotionClasses {
  auto: string;
  hover: string;
}

/**
 * Классы вращения по ступеням скорости. Медленные ступени (60/120/180 с) —
 * из того же ряда, что 12 и 18: у знака одна ось и одно правило движения, а
 * переключатель в настройках только выбирает ступень.
 */
const MOTION_CLASSES: Record<MarkMotion, MotionClasses> = {
  static: { auto: '', hover: '' },
  mid: {
    auto: 'animate-spin-mid',
    hover: 'group-hover:animate-spin-mid group-focus-within:animate-spin-mid',
  },
  slow: {
    auto: 'animate-spin-slow',
    hover: 'group-hover:animate-spin-slow group-focus-within:animate-spin-slow',
  },
  slow60: {
    auto: 'animate-spin-60',
    hover: 'group-hover:animate-spin-60 group-focus-within:animate-spin-60',
  },
  slow120: {
    auto: 'animate-spin-120',
    hover: 'group-hover:animate-spin-120 group-focus-within:animate-spin-120',
  },
  slow180: {
    auto: 'animate-spin-180',
    hover: 'group-hover:animate-spin-180 group-focus-within:animate-spin-180',
  },
};

/** Ось вращения — центр холста: у SVG-группы `transform-origin` по умолчанию `0 0`. */
const RING_PIVOT = { transformBox: 'view-box', transformOrigin: '50% 50%' } as const;

function ringClassName(turns: MarkMotion, motion: LogoMotion): string {
  if (motion === 'never') return '';
  return MOTION_CLASSES[turns][motion];
}

/** Рампа в разметке: стопы — те же индексы токенов, что и у снимка для вкладки. */
const BandGradient: React.FC<{ id: string; ramp: GradientRamp }> = ({ id, ramp }) => (
  <linearGradient
    id={id}
    gradientUnits="userSpaceOnUse"
    x1={LIGHT_FROM.x}
    y1={LIGHT_FROM.y}
    x2={LIGHT_TO.x}
    y2={LIGHT_TO.y}
  >
    {RAMP_STOPS[ramp].map(stop => (
      <stop key={stop.token} offset={stop.offset} style={{ stopColor: rampColorVar(ramp, stop.token) }} />
    ))}
  </linearGradient>
);

/** Имя градиента ленты: индекс слоя и индекс ленты внутри слоя. */
const bandFill = (uid: string, layerIndex: number, bandIndex: number): string =>
  `url(#${uid}-ring-${layerIndex}-${bandIndex})`;

const Layers: React.FC<{
  mark: MarkGeometry;
  uid: string;
  motion: LogoMotion;
  turns: MarkMotionChoice;
}> = ({ mark, uid, motion, turns }) => (
  <>
    {mark.layers.map((layer, layerIndex) => (
      <g
        key={layerIndex}
        data-testid="brand-mark-ring-group"
        className={ringClassName(resolveLayerMotion(layer.turns, turns), motion)}
        style={{
          ...RING_PIVOT,
          ...(layer.reverse ? { animationDirection: 'reverse' as const } : null),
        }}
      >
        {layer.bands.map((band, bandIndex) => (
          <path
            key={`band-${bandIndex}`}
            d={band.d}
            fill={
              band.ramp === 'sheen'
                ? 'hsl(var(--logo-hi))'
                : bandFill(uid, layerIndex, bandIndex)
            }
          />
        ))}
        {layer.highlights.map((d, highlightIndex) => (
          <path key={`hi-${highlightIndex}`} d={d} fill="hsl(var(--logo-hi))" />
        ))}
      </g>
    ))}
  </>
);

export interface OrichalcLogosLogoProps {
  spec: MarkSpec;
  className?: string;
  motion?: LogoMotion;
  /**
   * Скорость слоёв: `auto` — как задумано в варианте, иначе выбранная ступень
   * для всех слоёв сразу. `motion="never"` по-прежнему побеждает (`не крутится
   * вовсе`), поэтому «статично» из настроек и статичный снимок — разные вещи:
   * первое приходит сюда, второе — параметром `motion`.
   */
  turns?: MarkMotionChoice;
  /** Подпись для скринридера; без неё знак декоративный. */
  title?: string;
}

export const OrichalcLogosLogo: React.FC<OrichalcLogosLogoProps> = ({
  spec,
  className,
  motion = 'auto',
  turns = 'auto',
  title,
}) => {
  // `useId` содержит двоеточия — в `url(#…)` они ломают разбор идентификатора.
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const mark = buildMark(spec);

  return (
    <span
      data-testid="brand-mark-art"
      data-logo-variant={spec.id}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className={cn('relative block aspect-square', className)}
    >
      <svg
        viewBox={MARK_VIEW}
        data-testid="brand-mark-ring"
        aria-hidden
        fill="none"
        className="absolute inset-0 h-full w-full"
      >
        <defs>
          {mark.layers.map((layer, layerIndex) =>
            // Индекс ленты — её место в слое, а не в отфильтрованном списке:
            // имя градиента в `defs` и ссылка на него обязаны совпадать.
            layer.bands.map((band, bandIndex) =>
              band.ramp === 'sheen' ? null : (
                <BandGradient
                  key={`${layerIndex}-${bandIndex}`}
                  id={`${uid}-ring-${layerIndex}-${bandIndex}`}
                  ramp={band.ramp as GradientRamp}
                />
              )
            )
          )}
        </defs>
        <Layers mark={mark} uid={uid} motion={motion} turns={turns} />
      </svg>

      <svg
        viewBox={MARK_VIEW}
        data-testid="brand-mark-letter"
        aria-hidden
        fill="none"
        className="relative z-10 block h-full w-full"
      >
        {/* Свои градиенты у буквы: `url(#…)` через границу двух `<svg>` работает
            не везде (Safari), а второй набор стопов — это те же токены. */}
        <defs>
          {mark.letter.legs.map((leg, legIndex) => (
            <BandGradient
              key={`leg-${legIndex}`}
              id={`${uid}-leg-${legIndex}`}
              ramp={leg.ramp as GradientRamp}
            />
          ))}
        </defs>
        {mark.letter.legs.map((leg, legIndex) => (
          <path
            key={legIndex}
            d={leg.d}
            fill={`url(#${uid}-leg-${legIndex})`}
            stroke="hsl(var(--logo-ink-2))"
            strokeWidth={0.9}
            strokeLinejoin="round"
          />
        ))}
      </svg>
    </span>
  );
};
