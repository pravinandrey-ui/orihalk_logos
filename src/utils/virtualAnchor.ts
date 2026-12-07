/**
 * Якорь прокрутки виртуализированного списка.
 *
 * Задача одна: когда состав строк меняется (главу разделили, удалили, вставили),
 * место чтения должно остаться на экране. `scrollTop` — число в пикселях, и
 * после смены состава оно указывает в другое место: строки выше стали выше или
 * ниже, все оценки съехали, и текст «уезжает вверх».
 *
 * Поэтому запоминается не пиксель, а **строка**: её ключ и смещение внутри неё.
 * После пересчёта ключ находится в новом списке, и прокрутка встаёт на его новое
 * смещение. Ключ — не номер строки: номера как раз и съезжают.
 *
 * Функции чистые (без DOM), поэтому проверяются юнит-тестом, а не браузером.
 */

interface ScrollAnchor {
  /** Ключ первой видимой строки. */
  key: string;
  /** Смещение внутри строки: 0 — ровно по её верхней границе. */
  delta: number;
}

/**
 * Первая видимая строка по текущей прокрутке.
 *
 * `offsets[i]` — верхняя граница строки `i`. Берётся последняя строка, чья
 * граница не ниже прокрутки; для прокрутки за конец списка — последняя строка.
 */
export function computeAnchor(
  keys: string[],
  offsets: number[],
  scrollTop: number
): ScrollAnchor | null {
  if (keys.length === 0) return null;
  const top = Math.max(0, scrollTop);
  let index = 0;
  for (let i = 0; i < keys.length; i += 1) {
    if ((offsets[i] ?? 0) <= top + 0.5) index = i;
    else break;
  }
  const key = keys[index];
  if (key === undefined) return null;
  return { key, delta: top - (offsets[index] ?? 0) };
}

/**
 * Куда прокрутить после пересчёта. `null` — якорной строки больше нет (её
 * удалили): тогда трогать прокрутку нельзя, иначе читатель прыгнет в случайное
 * место.
 */
export function resolveAnchor(
  anchor: ScrollAnchor | null,
  keys: string[],
  offsets: number[]
): number | null {
  if (!anchor) return null;
  const index = keys.indexOf(anchor.key);
  if (index < 0) return null;
  return Math.max(0, (offsets[index] ?? 0) + anchor.delta);
}
