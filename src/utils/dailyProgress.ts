import type { Book } from '../types/book';
import { bookVolume } from './volumeCounters';

/** Локальный календарный день `YYYY-MM-DD`: полночь считается по часам устройства. */
export function localDayKey(timestamp = Date.now()): string {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export interface DailyProgress {
  day: string;
  startChars: number;
  currentChars: number;
  /** Чистый прирост за сегодня: написано минус удалено. */
  delta: number;
}

/**
 * Сколько знаков прибавилось сегодня. Если запись за сегодня ещё не создана,
 * прирост нулевой — прошлые дни не выдаются за сегодняшнюю работу.
 */
export function dailyProgress(book: Book | null | undefined, now = Date.now()): DailyProgress {
  const day = localDayKey(now);
  const currentChars = book ? bookVolume(book.chapters).chars : 0;
  const startChars =
    book?.dailyProgress?.day === day ? Math.max(0, book.dailyProgress.startChars) : currentChars;
  return { day, startChars, currentChars, delta: currentChars - startChars };
}

/** Единицы для перевода цели из выбранного счётчика в знаки с пробелами. */
export function goalCharsFromUnit(value: number, unit: 'authorSheets' | 'charsWithSpaces' | 'words'): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (unit === 'authorSheets') return Math.round(value * 40_000);
  if (unit === 'words') return Math.round(value * 6.2);
  return Math.round(value);
}

export function goalValueInUnit(
  chars: number,
  unit: 'authorSheets' | 'charsWithSpaces' | 'words'
): number {
  if (unit === 'authorSheets') return Math.round((chars / 40_000) * 100) / 100;
  if (unit === 'words') return Math.round(chars / 6.2);
  return Math.round(chars);
}

/** Сколько прошлых дней храним в книге: больше года не нужно для календаря. */
const DAILY_HISTORY_LIMIT = 400;

/**
 * Записывает чистый прирост за завершённый день в историю книги.
 * История — местная бухгалтерия устройства (не едет в синхронизацию и не
 * входит в отпечаток), поэтому ограничение по размеру здесь уместно.
 */
export function recordDailyHistory(
  history: Readonly<Record<string, number>> | undefined,
  day: string,
  delta: number
): Record<string, number> {
  const next: Record<string, number> = { ...(history ?? {}) };
  if (!day || !Number.isFinite(delta)) return next;
  next[day] = Math.round(delta);
  const keys = Object.keys(next).sort();
  if (keys.length > DAILY_HISTORY_LIMIT) {
    for (const old of keys.slice(0, keys.length - DAILY_HISTORY_LIMIT)) delete next[old];
  }
  return next;
}

/**
 * Записывает прирост завершённого дня по главам, чтобы цели публикационного
 * фрагмента считали только выбранные главы. Нулевые и пустые записи не храним.
 */
export function recordDailyChapterHistory(
  history: Readonly<Record<string, Record<string, number>>> | undefined,
  day: string,
  deltas: Readonly<Record<string, number>>
): Record<string, Record<string, number>> | undefined {
  if (!day || !Number.isFinite(Date.parse(`${day}T12:00:00`))) return history ? { ...history } : undefined;
  const changed: Record<string, number> = {};
  for (const [chapterId, raw] of Object.entries(deltas)) {
    if (!chapterId || !Number.isFinite(raw) || raw === 0) continue;
    changed[chapterId] = Math.round(raw);
  }
  if (Object.keys(changed).length === 0) {
    if (!history) return undefined;
    const next = { ...history };
    delete next[day];
    return Object.keys(next).length > 0 ? next : undefined;
  }
  const next: Record<string, Record<string, number>> = { ...(history ?? {}), [day]: changed };
  const keys = Object.keys(next).sort();
  if (keys.length > DAILY_HISTORY_LIMIT) {
    for (const old of keys.slice(0, keys.length - DAILY_HISTORY_LIMIT)) delete next[old];
  }
  return next;
}

export interface CalendarDay {
  /** Локальный день `YYYY-MM-DD`. */
  day: string;
  /**
   * Чистый прирост за день. `null` — данных нет (день до начала истории или
   * будущая дата в сетке текущей недели).
   */
  delta: number | null;
  isToday: boolean;
  isFuture: boolean;
}

/**
 * Сетка календаря по неделям (пн–вс), заканчивая текущей неделей. Сегодняшний
 * прирост считается по живому тексту и имеет приоритет над сохранённой
 * историей; прошлые дни берутся из `Book.dailyHistory`.
 */
export function calendarDays(
  book: Book | null | undefined,
  now = Date.now(),
  weeks = 12
): CalendarDay[] {
  const safeWeeks = Math.max(1, Math.floor(weeks));
  const today = new Date(now);
  today.setHours(12, 0, 0, 0);
  const todayKey = localDayKey(today.getTime());
  const todayDelta = dailyProgress(book, now).delta;
  const history = book?.dailyHistory ?? {};
  // Понедельник — первый столбец. `getDay()`: 0 = воскресенье.
  const dayOfWeek = (today.getDay() + 6) % 7;
  const start = new Date(today);
  start.setDate(today.getDate() - dayOfWeek - (safeWeeks - 1) * 7);

  const result: CalendarDay[] = [];
  for (let index = 0; index < safeWeeks * 7; index += 1) {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const day = localDayKey(date.getTime());
    const isFuture = day > todayKey;
    const isToday = day === todayKey;
    const stored = history[day];
    const delta = isFuture
      ? null
      : isToday
        ? todayDelta
        : typeof stored === 'number' && Number.isFinite(stored)
          ? stored
          : null;
    result.push({ day, delta, isToday, isFuture });
  }
  return result;
}

/**
 * Чистый прирост за последние `days` дней, включая сегодняшний. Пропущенные
 * дни считаются нулём: сумма честно показывает только известную работу.
 */
export function periodDelta(
  book: Book | null | undefined,
  days = 30,
  now = Date.now()
): number {
  const safeDays = Math.max(1, Math.floor(days));
  const history = book?.dailyHistory ?? {};
  let total = dailyProgress(book, now).delta;
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0);
  for (let index = 1; index < safeDays; index += 1) {
    cursor.setDate(cursor.getDate() - 1);
    const stored = history[localDayKey(cursor.getTime())];
    if (typeof stored === 'number' && Number.isFinite(stored)) total += stored;
  }
  return total;
}

/**
 * Серия дней подряд с чистым приростом. Если сегодня ещё не писали, серия не
 * сгорает до конца дня — считаем от вчерашнего дня; ноль или удаление
 * прерывают серию.
 */
export function writingStreak(book: Book | null | undefined, now = Date.now()): number {
  const history = book?.dailyHistory ?? {};
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0);
  let streak = 0;
  if (dailyProgress(book, now).delta > 0) {
    streak = 1;
  }
  cursor.setDate(cursor.getDate() - 1);
  for (let guard = 0; guard < DAILY_HISTORY_LIMIT; guard += 1) {
    const stored = history[localDayKey(cursor.getTime())];
    if (typeof stored !== 'number' || !Number.isFinite(stored) || stored <= 0) break;
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}


/** Прирост за конкретный день по книге: `null` — будущее или нет данных. */
export function calendarDayDelta(
  book: Book | null | undefined,
  day: string,
  now = Date.now()
): number | null {
  const todayKey = localDayKey(now);
  if (day === todayKey) return dailyProgress(book, now).delta;
  if (day > todayKey) return null;
  const stored = book?.dailyHistory?.[day];
  return typeof stored === 'number' && Number.isFinite(stored) ? stored : null;
}

export interface CalendarMonthDay extends CalendarDay {
  /** День относится к выбранному месяцу (а не к соседнему в сетке). */
  inMonth: boolean;
}

/**
 * Месячная сетка планирования: 42 дня (пн–вс), включая хвосты соседних месяцев,
 * чтобы недели не прыгали при перелистывании. Прирост берётся из той же
 * дневной истории, что и у полосы активности.
 */
export function calendarMonthDays(
  book: Book | null | undefined,
  year: number,
  monthIndex: number,
  now = Date.now()
): CalendarMonthDay[] {
  const first = new Date(year, monthIndex, 1, 12, 0, 0, 0);
  const offset = (first.getDay() + 6) % 7;
  const gridStart = new Date(year, monthIndex, 1 - offset, 12, 0, 0, 0);
  const todayKey = localDayKey(now);
  const result: CalendarMonthDay[] = [];
  for (let index = 0; index < 42; index += 1) {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    const day = localDayKey(date.getTime());
    const isFuture = day > todayKey;
    const isToday = day === todayKey;
    result.push({
      day,
      delta: calendarDayDelta(book, day, now),
      isToday,
      isFuture,
      inMonth: date.getMonth() === monthIndex,
    });
  }
  return result;
}
