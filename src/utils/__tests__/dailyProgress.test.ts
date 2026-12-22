import { describe, it, expect } from 'vitest';
import type { Book } from '../../types/book';
import {
  calendarDayDelta,
  calendarDays,
  calendarMonthDays,
  dailyProgress,
  goalCharsFromUnit,
  goalValueInUnit,
  localDayKey,
  periodDelta,
  recordDailyHistory,
  writingStreak,
} from '../dailyProgress';

function book(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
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
        content: '12345',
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

describe('dailyProgress', () => {
  it('считает локальный день и чистый прирост относительно старта дня', () => {
    const now = new Date(2026, 11, 16, 12, 0, 0).getTime();
    expect(localDayKey(now)).toBe('2026-12-16');
    const result = dailyProgress(
      book({ dailyProgress: { day: '2026-12-16', startChars: 3 } }),
      now
    );
    expect(result.delta).toBe(2);
    expect(result.currentChars).toBe(5);
  });

  it('без записи за сегодня не выдаёт прошлый объём за написанное сегодня', () => {
    const now = new Date(2026, 11, 16, 12, 0, 0).getTime();
    const result = dailyProgress(book({ dailyProgress: { day: '2026-12-15', startChars: 0 } }), now);
    expect(result.delta).toBe(0);
  });

  it('отрицательный прирост показывает удаление, а не ноль', () => {
    const now = new Date(2026, 11, 16, 12, 0, 0).getTime();
    const result = dailyProgress(
      book({ dailyProgress: { day: '2026-12-16', startChars: 10 } }),
      now
    );
    expect(result.delta).toBe(-5);
  });

  it('переводит цель между авторскими листами, знаками и словами', () => {
    expect(goalCharsFromUnit(10, 'authorSheets')).toBe(400_000);
    expect(goalCharsFromUnit(15_000, 'charsWithSpaces')).toBe(15_000);
    expect(goalValueInUnit(400_000, 'authorSheets')).toBe(10);
    expect(goalCharsFromUnit(2_250, 'words')).toBe(13_950);
  });

  it('записывает завершённый день в историю и ограничивает её размер', () => {
    let history: Record<string, number> | undefined;
    for (let index = 0; index < 405; index += 1) {
      history = recordDailyHistory(history, `day-${String(index).padStart(3, '0')}`, index);
    }
    expect(Object.keys(history ?? {})).toHaveLength(400);
    expect(history?.['day-404']).toBe(404);
    expect(history?.['day-000']).toBeUndefined();
  });

  it('строит календарную сетку по неделям: сегодня живой, будущее пустое', () => {
    const now = new Date(2026, 11, 16, 12, 0, 0).getTime();
    const days = calendarDays(
      book({
        dailyProgress: { day: '2026-12-16', startChars: 3 },
        dailyHistory: { '2026-12-15': 7 },
      }),
      now,
      2
    );
    expect(days).toHaveLength(14);
    expect(days[0].day).toBe('2026-12-07');
    expect(days[0].delta).toBeNull();
    const yesterday = days.find(day => day.day === '2026-12-15');
    const today = days.find(day => day.day === '2026-12-16');
    const tomorrow = days.find(day => day.day === '2026-12-17');
    expect(yesterday?.delta).toBe(7);
    expect(today).toMatchObject({ isToday: true, delta: 2 });
    expect(tomorrow).toMatchObject({ isFuture: true, delta: null });
  });

  it('считает серию дней и суммарный прирост за период', () => {
    const now = new Date(2026, 11, 16, 12, 0, 0).getTime();
    const withHistory = book({
      dailyProgress: { day: '2026-12-16', startChars: 3 },
      dailyHistory: { '2026-12-15': 100, '2026-12-14': 50, '2026-12-13': 0 },
    });
    expect(writingStreak(withHistory, now)).toBe(3);
    expect(periodDelta(withHistory, 4, now)).toBe(152);

    // Сегодня ещё не писали — серия не сгорает, считается от вчера.
    const notYetToday = book({
      dailyProgress: { day: '2026-12-16', startChars: 5 },
      dailyHistory: { '2026-12-15': 100, '2026-12-14': 50 },
    });
    expect(dailyProgress(notYetToday, now).delta).toBe(0);
    expect(writingStreak(notYetToday, now)).toBe(2);
  });
});


describe('календарь планирования по месяцам', () => {
  it('строит сетку с понедельника, включая хвосты соседних месяцев', () => {
    const now = new Date(2026, 11, 16, 12, 0, 0).getTime();
    const sample = book({
      dailyProgress: { day: '2026-12-16', startChars: 3 },
      dailyHistory: { '2026-12-15': 2000 },
    });
    const days = calendarMonthDays(sample, 2026, 11, now);
    expect(days).toHaveLength(42);
    expect(days[0]).toMatchObject({ day: '2026-11-30', inMonth: false });
    const first = days.find(day => day.day === '2026-12-01');
    expect(first).toMatchObject({ inMonth: true, delta: null, isFuture: false });
    const yesterday = days.find(day => day.day === '2026-12-15');
    expect(yesterday).toMatchObject({ inMonth: true, delta: 2000 });
    const tomorrow = days.find(day => day.day === '2026-12-17');
    expect(tomorrow).toMatchObject({ isFuture: true, delta: null });
  });

  it('календарь умеет листать другой месяц и отдавать прирост дня', () => {
    const now = new Date(2026, 11, 16, 12, 0, 0).getTime();
    const sample = book({ dailyHistory: { '2026-11-05': 500 } });
    expect(calendarDayDelta(sample, '2026-11-05', now)).toBe(500);
    expect(calendarDayDelta(sample, '2026-11-06', now)).toBeNull();
    expect(calendarDayDelta(sample, '2027-01-01', now)).toBeNull();
    const november = calendarMonthDays(sample, 2026, 10, now);
    expect(november.find(day => day.day === '2026-11-05')).toMatchObject({
      inMonth: true,
      delta: 500,
    });
  });
});
