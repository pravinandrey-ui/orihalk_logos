import { describe, expect, it } from 'vitest';
import {
  BACKUP_REMINDER_CHAPTERS,
  BACKUP_REMINDER_DAYS,
  shouldRemindBackup,
  type BackupSnapshot,
} from '../backupReminder';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-05-20T12:00:00Z').getTime();

function snapshot(overrides: Partial<BackupSnapshot> = {}): BackupSnapshot {
  return { lastBackupAt: null, baselineChapters: 0, ...overrides };
}

describe('shouldRemindBackup', () => {
  it('молчит на свежей установке с одной главой', () => {
    const state = shouldRemindBackup(snapshot(), 1, NOW);
    expect(state.shouldRemind).toBe(false);
    expect(state.daysSince).toBeNull();
    expect(state.summary).toBe('');
  });

  it('напоминает, если бэкапа не было и глав уже достаточно', () => {
    const state = shouldRemindBackup(snapshot(), BACKUP_REMINDER_CHAPTERS, NOW);
    expect(state.shouldRemind).toBe(true);
    expect(state.chaptersSince).toBe(BACKUP_REMINDER_CHAPTERS);
    expect(state.summary).toContain('Резервная копия не делалась');
    expect(state.summary).toContain(`${BACKUP_REMINDER_CHAPTERS}`);
  });

  it('молчит, пока не прошёл порог ни по дням, ни по главам', () => {
    const state = shouldRemindBackup(
      snapshot({ lastBackupAt: NOW - (BACKUP_REMINDER_DAYS - 1) * DAY, baselineChapters: 5 }),
      8,
      NOW
    );
    expect(state.shouldRemind).toBe(false);
    expect(state.daysSince).toBe(BACKUP_REMINDER_DAYS - 1);
    expect(state.chaptersSince).toBe(3);
  });

  it('срабатывает по дням и показывает оба счётчика', () => {
    const state = shouldRemindBackup(
      snapshot({ lastBackupAt: NOW - BACKUP_REMINDER_DAYS * DAY, baselineChapters: 4 }),
      9,
      NOW
    );
    expect(state.shouldRemind).toBe(true);
    expect(state.daysSince).toBe(BACKUP_REMINDER_DAYS);
    expect(state.chaptersSince).toBe(5);
    expect(state.summary).toContain(`${BACKUP_REMINDER_DAYS} дней назад`);
    expect(state.summary).toContain('5 глав назад');
  });

  it('срабатывает по главам, даже если бэкап был недавно', () => {
    const state = shouldRemindBackup(
      snapshot({ lastBackupAt: NOW - DAY, baselineChapters: 2 }),
      2 + BACKUP_REMINDER_CHAPTERS,
      NOW
    );
    expect(state.shouldRemind).toBe(true);
    expect(state.daysSince).toBe(1);
    expect(state.chaptersSince).toBe(BACKUP_REMINDER_CHAPTERS);
  });

  it('не уходит в минус, если глав стало меньше (удаление глав)', () => {
    const state = shouldRemindBackup(
      snapshot({ lastBackupAt: NOW - 2 * DAY, baselineChapters: 20 }),
      5,
      NOW
    );
    expect(state.chaptersSince).toBe(0);
    expect(state.shouldRemind).toBe(false);
  });
});
