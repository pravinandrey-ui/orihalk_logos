import { getJSON, setJSON } from './localStore';
import { STORAGE_KEYS } from './storageKeys';
import { countLabel } from './pluralize';

/**
 * Напоминание о резервной копии.
 *
 * Приложение хранит рукопись только в браузере, поэтому бэкап — единственная
 * защита от потери. Напоминание не «висит» постоянно: оно появляется, когда
 * прошло достаточно времени **или** написано достаточно глав с момента
 * последней выгрузки. Оба факта пишутся при выгрузке книг/пространства.
 *
 * Чистая функция `shouldRemindBackup` держит пороги и текст, поэтому решение
 * проверяется юнит-тестом, а `ProjectManager` только читает снимок.
 */

/** Сколько дней без бэкапа считаем поводом напомнить. */
export const BACKUP_REMINDER_DAYS = 14;
/** Сколько глав, написанных с последнего бэкапа, считаем поводом напомнить. */
export const BACKUP_REMINDER_CHAPTERS = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface BackupSnapshot {
  /** Момент последней выгрузки бэкапа; `null` — выгрузок ещё не было. */
  lastBackupAt: number | null;
  /** Сколько глав в книге было на момент выгрузки (для счётчика «глав назад»). */
  baselineChapters: number;
}

export interface BackupReminderState {
  /** Пора напомнить? */
  shouldRemind: boolean;
  /** Дней с последнего бэкапа; `null` — бэкапа ещё не было. */
  daysSince: number | null;
  /** Глав написано с последнего бэкапа (или всего, если бэкапа не было). */
  chaptersSince: number;
  /** Готовая строка-баннер. Пустая, если напоминать не нужно. */
  summary: string;
}

function positiveNumber(value: unknown): number | null {
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

/** Текущий снимок бэкапа из локального хранилища (битые значения → «не делался»). */
export function readBackupSnapshot(): BackupSnapshot {
  return {
    lastBackupAt: positiveNumber(getJSON<number>(STORAGE_KEYS.lastBackupAt)),
    baselineChapters: positiveNumber(getJSON<number>(STORAGE_KEYS.backupBaselineChapters)) ?? 0,
  };
}

const listeners = new Set<() => void>();

/**
 * Подписка на изменение снимка бэкапа: «Проекты» пересчитывают напоминание,
 * не дожидаясь перемонтирования после закрытия мастера выгрузки.
 */
export function subscribeBackupChanges(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Фиксирует состоявшуюся выгрузку бэкапа: момент и объём книги. */
export function markBackupDone(totalChapters: number, now: number = Date.now()): void {
  const chapters = Number.isFinite(totalChapters) ? Math.max(0, Math.round(totalChapters)) : 0;
  setJSON(STORAGE_KEYS.lastBackupAt, now);
  setJSON(STORAGE_KEYS.backupBaselineChapters, chapters);
  for (const listener of listeners) listener();
}

/**
 * Решение о напоминании. Порог срабатывает по любому из условий:
 *  - с последнего бэкапа прошло `BACKUP_REMINDER_DAYS` дней;
 *  - с последнего бэкапа написано `BACKUP_REMINDER_CHAPTERS` глав;
 *  - бэкапа не было ни разу и в книге уже `BACKUP_REMINDER_CHAPTERS` глав
 *    (на свежей установке с одной главой напоминание не мешает).
 */
export function shouldRemindBackup(
  snapshot: BackupSnapshot,
  currentChapters: number,
  now: number = Date.now()
): BackupReminderState {
  const total = Number.isFinite(currentChapters) ? Math.max(0, Math.round(currentChapters)) : 0;
  const baseline = Math.max(0, Math.round(snapshot.baselineChapters || 0));
  const chaptersSince = Math.max(0, total - baseline);

  const lastBackupAt = positiveNumber(snapshot.lastBackupAt);
  if (lastBackupAt === null) {
    const shouldRemind = total >= BACKUP_REMINDER_CHAPTERS;
    return {
      shouldRemind,
      daysSince: null,
      chaptersSince,
      summary: shouldRemind
        ? `Резервная копия не делалась: написано ${countLabel(total, ['глава', 'главы', 'глав'])}.`
        : '',
    };
  }

  const daysSince = Math.max(0, Math.floor((now - lastBackupAt) / DAY_MS));
  const shouldRemind = daysSince >= BACKUP_REMINDER_DAYS || chaptersSince >= BACKUP_REMINDER_CHAPTERS;
  if (!shouldRemind) {
    return { shouldRemind: false, daysSince, chaptersSince, summary: '' };
  }

  const parts = [`${countLabel(daysSince, ['день', 'дня', 'дней'])} назад`];
  if (chaptersSince > 0) {
    parts.push(`${countLabel(chaptersSince, ['глава', 'главы', 'глав'])} назад`);
  }
  return {
    shouldRemind: true,
    daysSince,
    chaptersSince,
    summary: `Резервная копия не делалась: ${parts.join(' / ')}.`,
  };
}
