import { beforeEach, describe, expect, it } from 'vitest';
import {
  RING_BACKUP_KEEP,
  backupFileName,
  backupTime,
  getRingHistory,
  listRingBackups,
  resetRingHistory,
  rotateRing,
  sortBackupNames,
  writeRingBackup,
  type RingBackupTarget,
} from '../storage/mirrorBackups';

/**
 * Кольцевые копии: последние три на книгу, старые уходят до записи новой.
 *
 * «До записи» — не педантизм: если удалять после, обрыв между шагами оставит
 * четыре файла, и правило «3 из 3» станет ложью в интерфейсе.
 */

interface MemoryTarget {
  target: RingBackupTarget;
  /** Журнал операций: по нему проверяется «удаляем до записи». */
  ops: string[];
}

function memoryTarget(): MemoryTarget {
  const store = new Map<string, Map<string, string>>();
  const ops: string[] = [];
  const bucket = (bookId: string) => {
    const existing = store.get(bookId);
    if (existing) return existing;
    const created = new Map<string, string>();
    store.set(bookId, created);
    return created;
  };

  const target: RingBackupTarget = {
    async list(bookId) {
      return [...bucket(bookId).keys()];
    },
    async write(bookId, name, content) {
      ops.push(`write:${name}`);
      bucket(bookId).set(name, content);
    },
    async remove(bookId, name) {
      ops.push(`remove:${name}`);
      bucket(bookId).delete(name);
    },
  };

  return { target, ops };
}

const T0 = Date.parse('2026-10-30T10:00:00.000Z');

beforeEach(() => {
  resetRingHistory();
});

describe('имена копий', () => {
  it('ISO-время без запрещённых символов и сортируемо лексикографически', () => {
    const early = backupFileName(T0);
    const late = backupFileName(T0 + 3_600_000);
    expect(early).toBe('2026-10-30T10-00-00-000Z.json');
    expect([late, early].sort()).toEqual([early, late]);
  });

  it('время читается обратно, чужой файл отбрасывается', () => {
    expect(backupTime(backupFileName(T0))).toBe(T0);
    expect(backupTime('book.json')).toBeNull();
    expect(backupTime('2026-10-30T10-00-00-000Z.tmp')).toBeNull();
  });
});

describe('writeRingBackup', () => {
  it('оставляет ровно три последние копии', async () => {
    const { target } = memoryTarget();
    for (let i = 0; i < 6; i++) {
      await writeRingBackup(target, 'book-1', `{"v":${i}}`, T0 + i * 1000);
    }

    const history = await listRingBackups(target, 'book-1');
    expect(RING_BACKUP_KEEP).toBe(3);
    expect(history.entries).toHaveLength(3);
    // Новые первыми: самая свежая — шестая.
    expect(history.entries.map(entry => backupTime(entry.name))).toEqual([
      T0 + 5000,
      T0 + 4000,
      T0 + 3000,
    ]);
    expect(history.lastAt).toBe(T0 + 5000);
  });

  it('удаляет старую копию до записи новой', async () => {
    const { target, ops } = memoryTarget();
    for (let i = 0; i < 4; i++) {
      await writeRingBackup(target, 'book-1', `{"v":${i}}`, T0 + i * 1000);
    }

    // Четвёртая запись: сначала remove (освободили место), потом write.
    const rotateOps = ops.slice(-2);
    expect(rotateOps[0].startsWith('remove:')).toBe(true);
    expect(rotateOps[1].startsWith('write:')).toBe(true);
  });

  it('история копий доступна интерфейсу сразу после записи', async () => {
    const { target } = memoryTarget();
    const { history } = await writeRingBackup(target, 'book-1', '{}', T0);
    expect(history.entries).toHaveLength(1);
    expect(getRingHistory('book-1').lastAt).toBe(T0);
  });
});

describe('rotateRing', () => {
  it('освобождает место под новую копию и не трогает лишнее', async () => {
    const { target } = memoryTarget();
    await writeRingBackup(target, 'book-1', '{}', T0);
    await writeRingBackup(target, 'book-1', '{}', T0 + 1000);
    await writeRingBackup(target, 'book-1', '{}', T0 + 2000);

    const { removed, kept } = await rotateRing(target, 'book-1');
    expect(removed).toEqual([backupFileName(T0)]);
    expect(kept).toEqual([backupFileName(T0 + 1000), backupFileName(T0 + 2000)]);
  });

  it('пустое кольцо ничего не удаляет', async () => {
    const { target, ops } = memoryTarget();
    const { removed, kept } = await rotateRing(target, 'book-1');
    expect(removed).toEqual([]);
    expect(kept).toEqual([]);
    expect(ops).toEqual([]);
  });
});

describe('sortBackupNames', () => {
  it('сортирует по времени и отбрасывает посторонние файлы', () => {
    const names = [
      backupFileName(T0 + 2000),
      'meta.json',
      backupFileName(T0),
      backupFileName(T0 + 1000),
    ];
    expect(sortBackupNames(names)).toEqual([
      backupFileName(T0),
      backupFileName(T0 + 1000),
      backupFileName(T0 + 2000),
    ]);
  });
});
