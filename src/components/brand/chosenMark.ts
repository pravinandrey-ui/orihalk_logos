/**
 * Выбранный знак бренда — один, и он данные, а не каталог.
 *
 * До этого файла знак был каталогом из 64 вариантов: витрина в настройках,
 * хранилище выбора (`logoVariant`), подписка `useSyncExternalStore` и скорость
 * отдельным ключом. Выбор сделан, поэтому вся подсистема ушла: осталась
 * спецификация `MarkSpec`, которую рисует `OrichalcLogosLogo` и из которой
 * `serialize.ts` собирает строку для иконки вкладки.
 *
 * «Лента двойная» — две ленты (внешняя светлая, встречная тонкая) и обычная
 * «Л»: кольцо вращается, буква стоит.
 *
 * Скорость — здесь же: `CHOSEN_MARK_TURNS = 'mid'` (12 с на виток из
 * `MOTION_SECONDS`). Обе ленты идут 12 секунд, встречная — в обратную сторону,
 * поэтому «12 секунд на виток» — одно число, а не по числу слоёв.
 */
import type { MarkMotionChoice, MarkSpec, RibbonSpec } from './markGeometry';

/**
 * Длинная лента через весь холст: 420° — виток с нахлёстом.
 * Толщина 13 при радиусе 39 даёт внешний край 45.5 — внутри поля холста.
 */
const longBand = (from: number, to: number, radius = 39, thickness = 13): RibbonSpec => ({
  radius,
  thickness,
  from,
  to,
  ramp: 'light',
});

/** Встречная тонкая лента: другой слой, поэтому ход противоположный. */
const counterBand = (from: number, to: number, radius = 33, thickness = 4): RibbonSpec => ({
  radius,
  thickness,
  from,
  to,
  ramp: 'deep',
});

/** Единственный знак приложения: шапка, заставка и иконка вкладки. */
export const CHOSEN_MARK: MarkSpec = {
  id: 51,
  name: 'Лента двойная',
  layers: [
    { kind: 'ribbons', turns: 'slow', ribbons: [longBand(-90, 330)] },
    { kind: 'ribbons', turns: 'mid', reverse: true, ribbons: [counterBand(40, 400)] },
  ],
  letter: { form: 'whole', stance: 16, weight: 7, apex: 'sharp' },
};

/** Скорость знака: 12 секунд на виток, у обеих лент она одна. */
export const CHOSEN_MARK_TURNS: MarkMotionChoice = 'mid';
