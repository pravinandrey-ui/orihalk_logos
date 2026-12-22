import type { Book, GoalMode, GoalPlan } from '../types/book';
import { localDayKey } from './dailyProgress';
import { bookVolume } from './volumeCounters';

export const GOAL_MODES: readonly GoalMode[] = ['total', 'daily', 'weekly', 'deadline'];

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Разумный горизонт планирования (~100 лет); защищает от битой даты в файле. */
const MAX_PLAN_DAYS = 36_600;

export function isGoalMode(value: unknown): value is GoalMode {
  return typeof value === 'string' && (GOAL_MODES as readonly string[]).includes(value);
}

/**
 * Терпимая нормализация плана: старые `{targetChars}` читаются как общая цель,
 * а явная область `selected` сохраняется даже при пустом списке глав — иначе
 * после удаления выбранных глав цель незаметно начинала бы считать всю книгу.
 */
export function normalizeGoalPlan(
  plan: GoalPlan | null | undefined,
  book?: Book | null
): GoalPlan | null {
  if (!plan || typeof plan !== 'object') return null;
  const mode: GoalMode = isGoalMode(plan.mode) ? plan.mode : 'total';
  const amount = Number(plan.targetChars);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const next: GoalPlan = { mode, targetChars: Math.round(amount) };
  if (mode === 'deadline' && typeof plan.deadline === 'string' && DAY_RE.test(plan.deadline)) {
    next.deadline = plan.deadline;
  }
  if (plan.dailyOverrides && typeof plan.dailyOverrides === 'object' && !Array.isArray(plan.dailyOverrides)) {
    const overrides: Record<string, number> = {};
    for (const [day, raw] of Object.entries(plan.dailyOverrides)) {
      const value = Number(raw);
      if (!DAY_RE.test(day) || !Number.isFinite(value) || value < 0) continue;
      overrides[day] = Math.round(value);
    }
    if (Object.keys(overrides).length > 0) next.dailyOverrides = overrides;
  }
  const rawIds = Array.isArray(plan.chapterIds)
    ? plan.chapterIds.filter((id): id is string => typeof id === 'string')
    : [];
  const wantsSelected =
    plan.scope === 'selected' || (plan.scope !== 'book' && rawIds.length > 0);
  if (wantsSelected) {
    const existing = book ? new Set(book.chapters.map(chapter => chapter.id)) : null;
    const ids = [...new Set(rawIds)].filter(id => !existing || existing.has(id));
    next.scope = 'selected';
    next.chapterIds = ids;
  } else if (plan.scope === 'book') {
    next.scope = 'book';
  }
  return next;
}

/** Локальная дата из `YYYY-MM-DD` (полдень, чтобы не ловить переходы DST). */
function parseDay(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date, 12, 0, 0, 0);
}

function addDays(day: string, amount: number): string {
  const date = parseDay(day);
  date.setDate(date.getDate() + amount);
  return localDayKey(date.getTime());
}

/** Выходной/отпуск/праздник по календарю; обычные сб/вс тоже нерабочие. */
export function isWorkingDay(book: Book | null | undefined, day: string): boolean {
  const mark = book?.calendarMarks?.[day];
  if (mark === 'weekend' || mark === 'vacation' || mark === 'holiday') return false;
  const weekday = parseDay(day).getDay();
  return weekday !== 0 && weekday !== 6;
}

/** Выбранные главы цели или `null` для всей книги. */
export function goalScopeIds(goal: GoalPlan | null | undefined): Set<string> | null {
  if (!goal) return null;
  if (goal.scope === 'selected' || (goal.chapterIds && goal.chapterIds.length > 0)) {
    return new Set(goal.chapterIds ?? []);
  }
  return null;
}

/** Объём в знаках для цели: вся книга или выбранные для публикации главы. */
export function goalScopeChars(book: Book, goal?: GoalPlan | null): number {
  const ids = goalScopeIds(goal);
  if (ids) {
    return bookVolume(book.chapters.filter(chapter => ids.has(chapter.id))).chars;
  }
  return bookVolume(book.chapters).chars;
}

/**
 * Чистый прирост за день в области цели. Для всей книги — общая дневная
 * история; для выбранных глав — снимок начала дня по главам и история по
 * главам, чтобы публикационная цель не сравнивалась с объёмом всей книги.
 */
function scopeDailyDelta(
  book: Book,
  goal: GoalPlan,
  day: string,
  now: number
): number {
  const todayKey = localDayKey(now);
  if (day > todayKey) return 0;
  const ids = goalScopeIds(goal);
  if (day === todayKey) {
    const progress = book.dailyProgress;
    if (progress?.day !== day) return 0;
    if (!ids) {
      return Math.max(0, bookVolume(book.chapters).chars - Math.max(0, progress.startChars));
    }
    if (!progress.chapterStartChars) return 0;
    let delta = 0;
    for (const chapter of book.chapters) {
      if (!ids.has(chapter.id)) continue;
      const start = progress.chapterStartChars[chapter.id];
      const current = bookVolume([chapter]).chars;
      delta += current - (typeof start === 'number' && Number.isFinite(start) ? Math.max(0, start) : 0);
    }
    return Math.max(0, delta);
  }
  if (!ids) {
    const stored = book.dailyHistory?.[day];
    return typeof stored === 'number' && Number.isFinite(stored) ? stored : 0;
  }
  const dayRecord = book.dailyChapterHistory?.[day];
  if (!dayRecord) return 0;
  let total = 0;
  for (const id of ids) total += dayRecord[id] ?? 0;
  return total;
}

function workingDaysBetween(book: Book, startDay: string, endDay: string): string[] {
  if (endDay < startDay) return [];
  const days: string[] = [];
  let cursor = startDay;
  let guard = 0;
  while (cursor <= endDay && guard < MAX_PLAN_DAYS) {
    if (isWorkingDay(book, cursor)) days.push(cursor);
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return days;
}

function weekDaysAround(day: string): string[] {
  const date = parseDay(day);
  const weekday = (date.getDay() + 6) % 7;
  const monday = addDays(day, -weekday);
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

function distributeEvenly(days: string[], totalChars: number): Record<string, number> {
  const result: Record<string, number> = {};
  if (days.length === 0) return result;
  const safeTotal = Math.max(0, Math.round(totalChars));
  const base = Math.floor(safeTotal / days.length);
  const remainder = safeTotal - base * days.length;
  days.forEach((day, index) => {
    result[day] = base + (index < remainder ? 1 : 0);
  });
  return result;
}

function deadlineTargets(
  book: Book,
  goal: GoalPlan,
  todayKey: string
): Record<string, number> {
  const deadline = goal.deadline;
  if (!deadline || !DAY_RE.test(deadline) || deadline < todayKey) return {};
  const days = workingDaysBetween(book, todayKey, deadline);
  if (days.length === 0) return {};
  const overrides = goal.dailyOverrides ?? {};
  const manualSum = days.reduce((sum, day) => sum + (overrides[day] ?? 0), 0);
  const remaining = Math.max(
    0,
    (goal.targetChars ?? 0) - goalScopeChars(book, goal) - manualSum
  );
  const autoDays = days.filter(day => overrides[day] === undefined);
  const distributed = distributeEvenly(autoDays, remaining);
  const targets: Record<string, number> = {};
  for (const day of days) {
    targets[day] = overrides[day] ?? distributed[day] ?? 0;
  }
  return targets;
}

/**
 * Недельная норма: остаток считается от фактически написанного за неделю и
 * делится только на оставшиеся рабочие дни (включая сегодня, если у него нет
 * ручной правки). Пропущенные дни не копятся долгом, а ручные правки в будущем
 * резервируются заранее.
 */
function weeklyTargets(
  book: Book,
  goal: GoalPlan,
  day: string,
  now: number
): Record<string, number> {
  const week = weekDaysAround(day);
  const todayKey = localDayKey(now);
  const weekStart = week[0];
  const weekEnd = week[6];
  const overrides = goal.dailyOverrides ?? {};
  const working = week.filter(candidate => isWorkingDay(book, candidate));
  const targets: Record<string, number> = {};
  for (const candidate of week) {
    if (overrides[candidate] !== undefined) targets[candidate] = overrides[candidate];
  }
  if (weekEnd < todayKey) return targets;
  if (weekStart > todayKey) {
    const manualSum = working.reduce((sum, candidate) => sum + (overrides[candidate] ?? 0), 0);
    const remaining = Math.max(0, (goal.targetChars ?? 0) - manualSum);
    const autoDays = working.filter(candidate => overrides[candidate] === undefined);
    const distributed = distributeEvenly(autoDays, remaining);
    for (const candidate of autoDays) targets[candidate] = distributed[candidate] ?? 0;
    return targets;
  }
  let pastActual = 0;
  for (const candidate of week) {
    if (candidate < todayKey) pastActual += scopeDailyDelta(book, goal, candidate, now);
  }
  const todayActual = scopeDailyDelta(book, goal, todayKey, now);
  const todayOverride = overrides[todayKey];
  const futureOverrides = week.reduce(
    (sum, candidate) => (candidate > todayKey ? sum + (overrides[candidate] ?? 0) : sum),
    0
  );
  const committed =
    pastActual +
    (todayOverride !== undefined ? Math.max(todayOverride, todayActual) : todayActual) +
    futureOverrides;
  const remaining = Math.max(0, (goal.targetChars ?? 0) - committed);
  const autoDays = working.filter(
    candidate =>
      candidate >= todayKey &&
      overrides[candidate] === undefined &&
      (candidate > todayKey || todayOverride === undefined)
  );
  const distributed = distributeEvenly(autoDays, remaining);
  for (const candidate of autoDays) targets[candidate] = distributed[candidate] ?? 0;
  return targets;
}

/**
 * Цели на набор дней за один расчёт: календарь не пересчитывает срок и неделю
 * заново для каждой ячейки. `null` — цели на этот день нет (общая цель или
 * прошедший день срока).
 */
export function dailyTargetsForDays(
  book: Book | null | undefined,
  goal: GoalPlan | null | undefined,
  days: readonly string[],
  now = Date.now()
): Record<string, number | null> {
  const result: Record<string, number | null> = {};
  for (const day of days) result[day] = null;
  if (!book || !goal || !goal.targetChars || goal.targetChars <= 0) return result;
  const mode = goal.mode ?? 'total';
  if (mode === 'total') return result;
  const unique = [...new Set(days)];
  const overrides = goal.dailyOverrides ?? {};
  if (mode === 'daily') {
    for (const day of unique) {
      result[day] =
        overrides[day] !== undefined
          ? overrides[day]
          : isWorkingDay(book, day)
            ? goal.targetChars
            : 0;
    }
    return result;
  }
  if (mode === 'weekly') {
    const weekCache = new Map<string, Record<string, number>>();
    for (const day of unique) {
      const week = weekDaysAround(day);
      const key = week[0];
      let targets = weekCache.get(key);
      if (!targets) {
        targets = weeklyTargets(book, goal, day, now);
        weekCache.set(key, targets);
      }
      result[day] = overrides[day] !== undefined ? overrides[day] : (targets[day] ?? 0);
    }
    return result;
  }
  const todayKey = localDayKey(now);
  const targets = deadlineTargets(book, goal, todayKey);
  for (const day of unique) {
    if (overrides[day] !== undefined) result[day] = overrides[day];
    else if (day < todayKey) result[day] = null;
    else result[day] = targets[day] ?? 0;
  }
  return result;
}

/**
 * Цель на конкретный день. Для `deadline` расчёт идёт от сегодняшнего дня и
 * пересчитывается после каждой написанной/удалённой главы: пропущенные дни
 * автоматически распределяются на оставшиеся рабочие дни. Ручная правка дня
 * (`dailyOverrides`) имеет приоритет и учитывается при распределении остатка.
 */
export function dailyTargetForDay(
  book: Book | null | undefined,
  goal: GoalPlan | null | undefined,
  day: string,
  now = Date.now()
): number | null {
  return dailyTargetsForDays(book, goal, [day], now)[day] ?? null;
}

export interface GoalSummary {
  mode: GoalMode;
  currentChars: number;
  /** Общий целевой объём для total/deadline или норма за период для daily/weekly. */
  targetChars: number;
  remainingChars: number | null;
  percent: number | null;
  /** Цель на сегодня (если она есть в выбранном формате). */
  todayTargetChars: number | null;
  /** Выполнено за сегодня/неделю для темпа. */
  periodActualChars: number | null;
  workingDaysLeft: number | null;
  deadline: string | null;
  /** Ближайший срок для daily/weekly не задан; для deadline — дата. */
  endDay: string | null;
}

export function goalSummary(
  book: Book,
  goal: GoalPlan | null | undefined,
  now = Date.now()
): GoalSummary | null {
  if (!goal || !goal.targetChars) return null;
  const mode = goal.mode ?? 'total';
  const currentChars = goalScopeChars(book, goal);
  const targetChars = goal.targetChars;
  const todayKey = localDayKey(now);
  if (mode === 'daily') {
    const todayTarget = dailyTargetForDay(book, goal, todayKey, now) ?? 0;
    const countsToday =
      isWorkingDay(book, todayKey) || goal.dailyOverrides?.[todayKey] !== undefined;
    const deltaToday = countsToday ? scopeDailyDelta(book, goal, todayKey, now) : 0;
    return {
      mode,
      currentChars,
      targetChars,
      remainingChars: null,
      percent: todayTarget > 0 ? Math.min(100, Math.round((deltaToday / todayTarget) * 100)) : null,
      todayTargetChars: todayTarget,
      periodActualChars: deltaToday,
      workingDaysLeft: null,
      deadline: null,
      endDay: null,
    };
  }
  if (mode === 'weekly') {
    const week = weekDaysAround(todayKey);
    const weekStart = week[0];
    const todayTarget = dailyTargetForDay(book, goal, todayKey, now) ?? 0;
    let weekActual = 0;
    for (const day of week) {
      if (day <= todayKey) weekActual += scopeDailyDelta(book, goal, day, now);
    }
    return {
      mode,
      currentChars,
      targetChars,
      remainingChars: null,
      percent: targetChars > 0 ? Math.min(100, Math.round((weekActual / targetChars) * 100)) : null,
      todayTargetChars: todayTarget,
      periodActualChars: weekActual,
      workingDaysLeft: null,
      deadline: null,
      endDay: addDays(weekStart, 6),
    };
  }
  const remainingChars = Math.max(0, targetChars - currentChars);
  const percent = targetChars > 0 ? Math.min(100, Math.round((currentChars / targetChars) * 100)) : 0;
  if (mode === 'deadline') {
    const deadline = goal.deadline ?? null;
    const todayTarget = dailyTargetForDay(book, goal, todayKey, now);
    const workingDaysLeft =
      deadline && deadline >= todayKey
        ? workingDaysBetween(book, todayKey, deadline).length
        : 0;
    return {
      mode,
      currentChars,
      targetChars,
      remainingChars,
      percent,
      todayTargetChars: todayTarget,
      periodActualChars: null,
      workingDaysLeft,
      deadline,
      endDay: deadline,
    };
  }
  return {
    mode: 'total',
    currentChars,
    targetChars,
    remainingChars,
    percent,
    todayTargetChars: null,
    periodActualChars: null,
    workingDaysLeft: null,
    deadline: null,
    endDay: null,
  };
}

/** Описание цели простыми словами для карточек и календаря. */
export function goalModeLabel(mode: GoalMode | undefined): string {
  if (mode === 'daily') return 'в день';
  if (mode === 'weekly') return 'в неделю';
  if (mode === 'deadline') return 'к дате';
  return 'общий объём';
}
