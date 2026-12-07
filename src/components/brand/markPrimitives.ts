/**
 * Примитивы знака: числа сетки и три функции, из которых собираются пути.
 *
 * Почему отдельный файл: и секторы (`markGeometry.ts`), и ленты
 * (`ribbonGeometry.ts`) считают точки на одной окружности в одной сетке. Общий
 * `polar` здесь — это не «утилита на будущее», а единственное место, где живёт
 * соглашение «0° — вправо, дальше по часовой»: разъедутся два экземпляра — знак
 * развалится на две несовпадающие половины.
 *
 * Импортов у файла нет вовсе, поэтому цикла «геометрия → ленты → геометрия»
 * быть не может.
 */

/** Холст знака: всё, что рисуется, живёт в этих координатах. */
export const MARK_VIEW = '0 0 100 100';

/** Сторона сетки: нужна сериализатору для `width`/`height`. */
export const MARK_GRID = 100;

/** Центр знака по обеим осям. */
export const MARK_CENTER = 50;

/** Минимальный внутренний радиус: буква не должна провалиться в центр. */
export const MIN_INNER_RADIUS = 12;

/** Округление координат: лишние знаки после запятой только раздувают строку. */
export const round = (value: number): number => Math.round(value * 100) / 100;

/** Точка на окружности: 0° — вправо, положительный угол — по часовой стрелке. */
export function polar(radius: number, deg: number): { x: number; y: number } {
  const angle = (deg * Math.PI) / 180;
  return {
    x: round(MARK_CENTER + radius * Math.cos(angle)),
    y: round(MARK_CENTER + radius * Math.sin(angle)),
  };
}

/** Пара координат в виде, который понимает атрибут `d`. */
export const xy = (point: { x: number; y: number }): string => `${point.x} ${point.y}`;

/**
 * Дуговой сектор: внешняя дуга по часовой, внутренняя — назад. `large` — флаг
 * большой дуги; `sweep` у внешней 1, у внутренней 0, иначе кольцо выворачивается.
 */
export function sector(outerR: number, innerR: number, from: number, to: number): string {
  const large = to - from > 180 ? 1 : 0;
  const outerFrom = xy(polar(outerR, from));
  const outerTo = xy(polar(outerR, to));
  const innerTo = xy(polar(innerR, to));
  const innerFrom = xy(polar(innerR, from));
  return (
    `M${outerFrom}A${round(outerR)} ${round(outerR)} 0 ${large} 1 ${outerTo}` +
    `L${innerTo}A${round(innerR)} ${round(innerR)} 0 ${large} 0 ${innerFrom}Z`
  );
}
