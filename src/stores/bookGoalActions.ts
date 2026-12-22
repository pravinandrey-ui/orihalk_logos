/**
 * Срез стора «цели и календарь»: дневная точка отсчёта, отметки дней и цели
 * книги/публикационного фрагмента. Вынесено из `useBookStore` по тому же шву,
 * что сущности и термины: фабрика получает `set`/`get` стора, запись идёт
 * единым путём `commitBook`.
 */
import type { StoreApi } from 'zustand';
import type { Book, CalendarDayMark, GoalPlan } from '../types/book';
import type { BookState } from './useBookStore';
import { commitBook } from './commitBook';
import { bookVolume } from '../utils/volumeCounters';
import {
  dailyProgress,
  localDayKey,
  recordDailyChapterHistory,
  recordDailyHistory,
} from '../utils/dailyProgress';
import { normalizeGoalPlan } from '../utils/writingGoals';

export interface GoalActions {
  /** Зафиксировать начало сегодняшнего дня для дневного счётчика (один раз в сутки). */
  ensureDailyProgress: (now?: number) => boolean;
  /** Цель книги или публикационного фрагмента в знаках; `null` снимает цель. */
  setBookGoal: (kind: 'writingGoal' | 'publicationGoal', goal: GoalPlan | number | null) => void;
  /** Пометка дня в календаре планирования; `null` снимает отметку. */
  setCalendarMark: (day: string, mark: CalendarDayMark | null) => void;
}

export function createGoalActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): GoalActions {
  return {
    ensureDailyProgress: now => {
      const current = get().currentBook;
      if (!current) return false;
      const day = localDayKey(now ?? Date.now());
      if (current.dailyProgress?.day === day) return false;
      // Старт нового дня — текущий объём книги и глав до первой правки этого дня.
      const volume = dailyProgress(
        { ...current, dailyProgress: undefined } as typeof current,
        now
      ).currentChars;
      const chapterStartChars = Object.fromEntries(
        current.chapters.map(chapter => [chapter.id, bookVolume([chapter]).chars])
      );
      // Закрываем прошлый день: его чистый прирост уходит в историю до сброса
      // точки отсчёта. Пропущенные дни (приложение не открывали) не выдумываем.
      const previous = current.dailyProgress;
      const previousChapterStarts = previous?.chapterStartChars;
      const chapterDeltas: Record<string, number> = {};
      if (previousChapterStarts) {
        const chapterIds = new Set([
          ...Object.keys(previousChapterStarts),
          ...current.chapters.map(chapter => chapter.id),
        ]);
        for (const id of chapterIds) {
          const start = previousChapterStarts[id];
          if (typeof start !== 'number' || !Number.isFinite(start)) continue;
          chapterDeltas[id] = (chapterStartChars[id] ?? 0) - Math.max(0, start);
        }
      }
      const dailyHistory =
        previous && previous.day !== day
          ? recordDailyHistory(
              current.dailyHistory,
              previous.day,
              volume - Math.max(0, previous.startChars)
            )
          : current.dailyHistory;
      const dailyChapterHistory =
        previous && previous.day !== day && previousChapterStarts
          ? recordDailyChapterHistory(
              current.dailyChapterHistory,
              previous.day,
              chapterDeltas
            )
          : current.dailyChapterHistory;
      const updated: Book = {
        ...current,
        dailyProgress: { day, startChars: volume, chapterStartChars },
        ...(dailyHistory ? { dailyHistory } : {}),
        ...(dailyChapterHistory ? { dailyChapterHistory } : {}),
      };
      commitBook(set, get, updated, { skipBookList: true });
      return true;
    },

    setCalendarMark: (day, mark) => {
      const current = get().currentBook;
      if (!current || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
      const marks: Record<string, CalendarDayMark> = { ...(current.calendarMarks ?? {}) };
      if (mark) marks[day] = mark;
      else delete marks[day];
      const updated = { ...current, updatedAt: Date.now() };
      if (Object.keys(marks).length > 0) updated.calendarMarks = marks;
      else delete updated.calendarMarks;
      commitBook(set, get, updated, { skipBookList: true });
    },

    setBookGoal: (kind, goal) => {
      const current = get().currentBook;
      if (!current) return;
      const normalized =
        typeof goal === 'number'
          ? goal > 0
            ? { mode: 'total' as const, targetChars: Math.round(goal) }
            : null
          : goal
            ? normalizeGoalPlan(goal, current)
            : null;
      const updated = { ...current, updatedAt: Date.now() };
      if (kind === 'writingGoal') {
        if (normalized) updated.writingGoal = normalized;
        else delete updated.writingGoal;
      } else if (normalized) updated.publicationGoal = normalized;
      else delete updated.publicationGoal;
      commitBook(set, get, updated, { skipBookList: true });
    },
  };
}
