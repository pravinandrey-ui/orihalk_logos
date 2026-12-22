import { describe, it, expect } from 'vitest';
import type { Book } from '../../types/book';
import {
  dailyTargetForDay,
  dailyTargetsForDays,
  goalScopeChars,
  goalSummary,
  isWorkingDay,
  normalizeGoalPlan,
} from '../writingGoals';
import { localDayKey } from '../dailyProgress';

const DAY = 40_000;

function book(overrides: Partial<Book> = {}): Book {
  return {
    id: 'goal-book',
    title: 'Книга',
    genre: 'Проза',
    synopsis: '',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [
      {
        id: 'c1',
        number: 1,
        title: 'Глава 1',
        plan: '',
        content: 'а'.repeat(5000),
        entitiesChanged: [],
        contentHistory: [],
        wordCount: 1,
      },
      {
        id: 'c2',
        number: 2,
        title: 'Глава 2',
        plan: '',
        content: 'б'.repeat(3000),
        entitiesChanged: [],
        contentHistory: [],
        wordCount: 1,
      },
    ],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  } as Book;
}

const now = new Date(2026, 11, 16, 12, 0, 0).getTime(); // среда, 16.12.2026
const TODAY = localDayKey(now);

describe('writingGoals: нормализация', () => {
  it('старую цель без режима читает как общий объём', () => {
    expect(normalizeGoalPlan({ targetChars: 400_000 })).toEqual({
      mode: 'total',
      targetChars: 400_000,
    });
  });

  it('отбрасывает мусор и неизвестные главы, сохраняет ручные правки дней', () => {
    const plan = normalizeGoalPlan(
      {
        mode: 'deadline',
        targetChars: 80_000,
        deadline: '2026-12-31',
        dailyOverrides: { '2026-12-17': 5000, bad: 1, '2026-12-18': -2 },
        chapterIds: ['c1', 'missing', 'c1'],
      },
      book()
    );
    expect(plan).toEqual({
      mode: 'deadline',
      targetChars: 80_000,
      deadline: '2026-12-31',
      dailyOverrides: { '2026-12-17': 5000 },
      scope: 'selected',
      chapterIds: ['c1'],
    });
  });

  it('сохраняет явную область выбранных глав даже после удаления всех глав', () => {
    const plan = normalizeGoalPlan(
      { mode: 'total', targetChars: 5000, scope: 'selected', chapterIds: ['missing'] },
      book()
    );
    expect(plan).toEqual({
      mode: 'total',
      targetChars: 5000,
      scope: 'selected',
      chapterIds: [],
    });
    expect(goalScopeChars(book(), plan)).toBe(0);
  });

  it('явная область всей книги снимает старые выбранные главы', () => {
    expect(
      normalizeGoalPlan(
        { mode: 'total', targetChars: 5000, scope: 'book', chapterIds: ['c1'] },
        book()
      )
    ).toEqual({ mode: 'total', targetChars: 5000, scope: 'book' });
  });

  it('пустую или отрицательную цель снимает', () => {
    expect(normalizeGoalPlan({ mode: 'total', targetChars: 0 })).toBeNull();
    expect(normalizeGoalPlan(null)).toBeNull();
  });
});

describe('writingGoals: рабочие дни и темп', () => {
  it('обычные выходные и отмеченные календарём дни нерабочие', () => {
    expect(isWorkingDay(book(), '2026-12-18')).toBe(true); // пятница
    expect(isWorkingDay(book(), '2026-12-19')).toBe(false); // суббота
    expect(isWorkingDay(book(), '2026-12-20')).toBe(false); // воскресенье
    expect(
      isWorkingDay(book({ calendarMarks: { '2026-12-18': 'vacation' } }), '2026-12-18')
    ).toBe(false);
  });

  it('дневной темп: норма в рабочий день и ноль в выходной', () => {
    const plan = { mode: 'daily' as const, targetChars: DAY };
    expect(dailyTargetForDay(book(), plan, '2026-12-18', now)).toBe(DAY);
    expect(dailyTargetForDay(book(), plan, '2026-12-19', now)).toBe(0);
  });

  it('недельный темп: остаток нормы делится только на оставшиеся рабочие дни', () => {
    const plan = {
      mode: 'weekly' as const,
      targetChars: DAY,
      dailyOverrides: { '2026-12-17': 20_000 },
    };
    // Среда 16 декабря: 17-е — ручная правка 20 000, остаток 20 000 на 16-е и 18-е.
    expect(dailyTargetForDay(book(), plan, '2026-12-16', now)).toBe(10_000);
    expect(dailyTargetForDay(book(), plan, '2026-12-17', now)).toBe(20_000);
    expect(dailyTargetForDay(book(), plan, '2026-12-18', now)).toBe(10_000);
    expect(dailyTargetForDay(book(), plan, '2026-12-19', now)).toBe(0);
    const summary = goalSummary(book({ publicationGoal: plan }), plan, now);
    expect(summary?.mode).toBe('weekly');
    expect(summary?.targetChars).toBe(DAY);
  });

  it('недельный темп перераспределяет отставание на оставшиеся рабочие дни', () => {
    const sample = book({
      dailyHistory: { '2026-12-14': 2000, '2026-12-15': 3000 },
    });
    const plan = {
      mode: 'weekly' as const,
      targetChars: DAY,
      dailyOverrides: { '2026-12-17': 20_000 },
    };
    // Пн–Вт написано 5 000, Чт — своя правка 20 000, остаток 15 000 на Ср и Пт.
    expect(dailyTargetForDay(sample, plan, '2026-12-16', now)).toBe(7500);
    expect(dailyTargetForDay(sample, plan, '2026-12-18', now)).toBe(7500);
    const summary = goalSummary(sample, plan, now);
    expect(summary?.periodActualChars).toBe(5000);
    expect(summary?.percent).toBe(13);
  });

  it('недельный темп учитывает написанное сегодня и не задваивает ручную правку', () => {
    const sample = book({
      dailyHistory: { '2026-12-14': 2000, '2026-12-15': 3000 },
      dailyProgress: { day: TODAY, startChars: 5000 },
    });
    // Всего сегодня написано 3 000 (8 000 − 5 000), отставание уже сократилось.
    const plan = {
      mode: 'weekly' as const,
      targetChars: DAY,
      dailyOverrides: { '2026-12-17': 20_000 },
    };
    expect(goalSummary(sample, plan, now)?.periodActualChars).toBe(8000);
    expect(dailyTargetForDay(sample, plan, '2026-12-16', now)).toBe(6000);
    expect(dailyTargetForDay(sample, plan, '2026-12-18', now)).toBe(6000);
  });

  it('цели на месяц считаются одним пакетом без расхождений с поштучным расчётом', () => {
    const sample = book({ calendarMarks: { '2026-12-18': 'vacation' } });
    const plan = {
      mode: 'deadline' as const,
      targetChars: 50_000,
      deadline: '2026-12-23',
      dailyOverrides: { '2026-12-17': 10_000 },
    };
    const days = Array.from({ length: 12 }, (_, index) =>
      localDayKey(new Date(2026, 11, 14 + index, 12).getTime())
    );
    const batch = dailyTargetsForDays(sample, plan, days, now);
    for (const day of days) {
      expect(batch[day]).toBe(dailyTargetForDay(sample, plan, day, now));
    }
  });

  it('срок: остаток делится на рабочие дни, отпуск и ручные правки учитываются', () => {
    const sample = book({
      calendarMarks: { '2026-12-18': 'vacation', '2026-12-21': 'holiday' },
    });
    // Цель 50 000, уже написано 8 000 → остаток 42 000.
    const plan = {
      mode: 'deadline' as const,
      targetChars: 50_000,
      deadline: '2026-12-23',
      dailyOverrides: { '2026-12-17': 10_000 },
    };
    // Рабочие дни 16, 17, 22, 23 (18 отпуск, 21 праздник, выходные).
    // После правки 17-го остаётся 32 000 на 16, 22 и 23.
    expect(dailyTargetForDay(sample, plan, '2026-12-16', now)).toBe(10_667);
    expect(dailyTargetForDay(sample, plan, '2026-12-17', now)).toBe(10_000);
    expect(dailyTargetForDay(sample, plan, '2026-12-22', now)).toBe(10_667);
    expect(dailyTargetForDay(sample, plan, '2026-12-18', now)).toBe(0);
    expect(dailyTargetForDay(sample, plan, '2026-12-23', now)).toBe(10_666);
    expect(dailyTargetForDay(sample, plan, '2026-12-24', now)).toBe(0);
  });

  it('срок пересчитывается, когда написано больше: пропуск не копится долгом', () => {
    const plan = { mode: 'deadline' as const, targetChars: 50_000, deadline: '2026-12-23' };
    const before = book();
    // Написали ещё 15 000 знаков — остаток 27 000 на 6 рабочих дней (16–23 декабря).
    const after = book({
      chapters: [
        { ...book().chapters[0], content: 'а'.repeat(20_000) },
        book().chapters[1],
      ],
    });
    expect(goalSummary(before, plan, now)?.remainingChars).toBe(42_000);
    expect(goalSummary(after, plan, now)?.remainingChars).toBe(27_000);
    expect(dailyTargetForDay(before, plan, '2026-12-16', now)).toBe(7000);
    expect(dailyTargetForDay(after, plan, '2026-12-16', now)).toBe(4500);
  });

  it('цель публикационного фрагмента считает только выбранные главы', () => {
    const scoped = book({
      publicationGoal: { mode: 'total', targetChars: 5000, chapterIds: ['c1'] },
    });
    expect(goalScopeChars(scoped, scoped.publicationGoal)).toBe(5000);
    const summary = goalSummary(scoped, scoped.publicationGoal, now);
    expect(summary?.currentChars).toBe(5000);
    expect(summary?.percent).toBe(100);
    expect(summary?.remainingChars).toBe(0);
    // Без выбора глав — вся книга.
    expect(goalScopeChars(scoped, { mode: 'total', targetChars: 5000 })).toBe(8000);
  });

  it('дневной и недельный прогресс публикационного фрагмента идёт по выбранным главам', () => {
    const dailyPlan = {
      mode: 'daily' as const,
      targetChars: 2000,
      scope: 'selected' as const,
      chapterIds: ['c1'],
    };
    const dailyBook = book({
      dailyProgress: {
        day: TODAY,
        startChars: 6000,
        chapterStartChars: { c1: 4000, c2: 2000 },
      },
      publicationGoal: dailyPlan,
    });
    // Прирост всей книги 2 000, но в выбранной главе c1 — только 1 000.
    const daily = goalSummary(dailyBook, dailyPlan, now);
    expect(daily?.periodActualChars).toBe(1000);
    expect(daily?.percent).toBe(50);

    const weeklyPlan = {
      mode: 'weekly' as const,
      targetChars: 10_000,
      scope: 'selected' as const,
      chapterIds: ['c1'],
    };
    const weeklyBook = book({
      dailyChapterHistory: {
        '2026-12-14': { c1: 1500, c2: 500 },
        '2026-12-15': { c1: 500, c2: 1000 },
      },
      dailyProgress: {
        day: TODAY,
        startChars: 6000,
        chapterStartChars: { c1: 4000, c2: 2000 },
      },
      publicationGoal: weeklyPlan,
    });
    const weekly = goalSummary(weeklyBook, weeklyPlan, now);
    // Пн 1 500 + Вт 500 + Ср 1 000 по c1 = 3 000; c2 не учитывается.
    expect(weekly?.periodActualChars).toBe(3000);
    expect(weekly?.percent).toBe(30);
    expect(dailyTargetForDay(weeklyBook, weeklyPlan, '2026-12-16', now)).toBe(2334);
  });

  it('сводка общего объёма и дневного темпа считается понятно', () => {
    const total = goalSummary(book({ writingGoal: { mode: 'total', targetChars: 16_000 } }), {
      mode: 'total',
      targetChars: 16_000,
    }, now);
    expect(total).toMatchObject({
      currentChars: 8000,
      percent: 50,
      remainingChars: 8000,
      todayTargetChars: null,
    });

    const dailyPlan = { mode: 'daily' as const, targetChars: 2000 };
    const dailyBook = book({
      dailyProgress: { day: TODAY, startChars: 6500 },
      writingGoal: dailyPlan,
    });
    const daily = goalSummary(dailyBook, dailyPlan, now);
    expect(daily?.todayTargetChars).toBe(2000);
    expect(daily?.periodActualChars).toBe(1500);
    expect(daily?.percent).toBe(75);
    expect(daily?.remainingChars).toBeNull();
  });
});
