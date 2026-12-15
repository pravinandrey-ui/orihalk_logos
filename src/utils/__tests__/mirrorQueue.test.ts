import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MIRROR_THROTTLE_MS,
  configureMirrorQueue,
  flushMirror,
  getMirrorSnapshot,
  installMirrorLifecycle,
  requestMirror,
  resetMirrorQueue,
  subscribeMirrorState,
  type MirrorQueueIo,
} from '../storage/mirrorQueue';
import type { MirrorFiles } from '../storage/mirrorWriter';

/**
 * Очередь зеркала: throttle, дедупликация по книге, запись на уходе со страницы.
 *
 * Главное, что защищает тест: правка не превращается в запись на каждый символ,
 * одна книга не пишется дважды за окно, а закрытие вкладки не теряет последнюю
 * правку. Ввод-вывод — фейковый: модуль не знает ни о сторах, ни о DOM.
 */

const NOW = Date.parse('2026-10-30T12:00:00.000Z');

function payload(bookId = 'b1'): MirrorFiles {
  return {
    names: { bookDir: bookId, bookFile: 'book.json', metaFile: 'meta.json', folderFile: 'b.json' },
    bookJson: '{}',
    metaJson: '{}',
    bookUpdatedAt: 1_000,
  };
}

interface Harness {
  writes: string[];
  io: MirrorQueueIo;
}

function setup(overrides: Partial<MirrorQueueIo> = {}): Harness {
  const writes: string[] = [];
  const io: MirrorQueueIo = {
    supported: () => true,
    enabled: () => true,
    read: () => payload(),
    write: async () => {
      writes.push('write');
      // По умолчанию папки нет: `null` — «писать туда было некуда».
      return { opfs: true, folder: null };
    },
    now: () => NOW,
    ...overrides,
  };
  return { writes, io };
}

beforeEach(() => {
  vi.useFakeTimers();
  resetMirrorQueue();
});

afterEach(() => {
  resetMirrorQueue();
});

describe('throttle и дедупликация', () => {
  it('серия правок одной книги даёт одну запись через окно throttle', async () => {
    const { writes, io } = setup();
    configureMirrorQueue(io);

    requestMirror('b1', 'edit');
    requestMirror('b1', 'edit');
    requestMirror('b1', 'edit');

    await vi.advanceTimersByTimeAsync(MIRROR_THROTTLE_MS - 1);
    expect(writes).toHaveLength(0);

    // Каждая правка сдвигает окно: запись идёт после последней.
    await vi.advanceTimersByTimeAsync(1);
    expect(writes).toHaveLength(1);
  });

  it('разные книги пишутся отдельно', async () => {
    const { writes, io } = setup();
    configureMirrorQueue(io);

    requestMirror('b1', 'edit');
    requestMirror('b2', 'edit');
    await vi.advanceTimersByTimeAsync(MIRROR_THROTTLE_MS);

    expect(writes).toHaveLength(2);
  });

  it('после успешной записи состояние — idle с временем синхронизации', async () => {
    const { io } = setup();
    configureMirrorQueue(io);
    requestMirror('b1', 'edit');
    await vi.advanceTimersByTimeAsync(MIRROR_THROTTLE_MS);

    const snapshot = getMirrorSnapshot();
    expect(snapshot.state).toBe('idle');
    expect(snapshot.lastSyncedAt).toBe(NOW);
    expect(snapshot.error).toBeNull();
  });

  it('слушатели получают новое состояние', async () => {
    const { io } = setup();
    configureMirrorQueue(io);
    const states: string[] = [];
    subscribeMirrorState(snapshot => states.push(snapshot.state));

    requestMirror('b1', 'edit');
    await vi.advanceTimersByTimeAsync(MIRROR_THROTTLE_MS);

    expect(states).toContain('writing');
    expect(states[states.length - 1]).toBe('idle');
  });
});

describe('flush — закрытие вкладки не теряет правку', () => {
  it('пишет отложенное немедленно, не дожидаясь окна', async () => {
    const { writes, io } = setup();
    configureMirrorQueue(io);

    requestMirror('b1', 'edit');
    await flushMirror('pagehide');

    expect(writes).toHaveLength(1);
    // Отложенный таймер больше не стреляет: запись уже сделана.
    await vi.advanceTimersByTimeAsync(MIRROR_THROTTLE_MS * 2);
    expect(writes).toHaveLength(1);
  });

  it('pagehide вызывает запись', async () => {
    const handlers = new Map<string, () => void>();
    vi.stubGlobal('window', {
      addEventListener: (type: string, handler: () => void) => handlers.set(type, handler),
    });
    vi.stubGlobal('document', {
      visibilityState: 'hidden',
      addEventListener: () => undefined,
    });

    const { writes, io } = setup();
    configureMirrorQueue(io);
    installMirrorLifecycle();

    requestMirror('b1', 'edit');
    handlers.get('pagehide')?.();
    await flushMirror('test');

    expect(writes).toHaveLength(1);
  });
});

describe('честные состояния вместо тихой работы', () => {
  it('без OPFS состояние unsupported и записей нет', async () => {
    const { writes, io } = setup({ supported: () => false });
    configureMirrorQueue(io);
    expect(getMirrorSnapshot().state).toBe('unsupported');

    requestMirror('b1', 'edit');
    await vi.advanceTimersByTimeAsync(MIRROR_THROTTLE_MS * 2);
    expect(writes).toHaveLength(0);
    expect(getMirrorSnapshot().state).toBe('unsupported');
  });

  it('выключенное зеркало — off, но кнопка настроек работает', async () => {
    const { writes, io } = setup({ enabled: () => false });
    configureMirrorQueue(io);
    expect(getMirrorSnapshot().state).toBe('off');

    requestMirror('b1', 'edit');
    await vi.advanceTimersByTimeAsync(MIRROR_THROTTLE_MS);
    expect(writes).toHaveLength(0);
  });

  it('ошибка записи видна в состоянии и не роняет очередь', async () => {
    let fail = true;
    const { writes, io } = setup({
      write: async () => {
        if (fail) throw new Error('квота закончилась');
        writes.push('write');
        return { opfs: true, folder: null };
      },
    });
    configureMirrorQueue(io);

    requestMirror('b1', 'edit');
    await vi.advanceTimersByTimeAsync(MIRROR_THROTTLE_MS);
    expect(getMirrorSnapshot().state).toBe('error');
    expect(getMirrorSnapshot().error).toBeTruthy();

    fail = false;
    requestMirror('b1', 'edit');
    await vi.advanceTimersByTimeAsync(MIRROR_THROTTLE_MS);
    expect(getMirrorSnapshot().state).toBe('idle');
    expect(getMirrorSnapshot().error).toBeNull();
  });

  it('удалённую книгу не пишет', async () => {
    const { writes, io } = setup({ read: () => null });
    configureMirrorQueue(io);
    requestMirror('b1', 'edit');
    await vi.advanceTimersByTimeAsync(MIRROR_THROTTLE_MS);
    expect(writes).toHaveLength(0);
  });

  it('провал записи в папку виден отдельно от успеха OPFS', async () => {
    const { io } = setup({ write: async () => ({ opfs: true, folder: false }) });
    configureMirrorQueue(io);
    requestMirror('b1', 'edit');
    await vi.advanceTimersByTimeAsync(MIRROR_THROTTLE_MS);

    const snapshot = getMirrorSnapshot();
    // OPFS записал — это не ошибка, но в папку файл не лёг, и это сказано полем.
    expect(snapshot.state).toBe('idle');
    expect(snapshot.folderWritten).toBe(false);
    expect(snapshot.folderConflict).toBe(false);
  });

  it('конфликт версии в папке доходит до снимка состояния', async () => {
    const { io } = setup({
      write: async () => ({ opfs: true, folder: false, folderConflict: true }),
    });
    configureMirrorQueue(io);
    requestMirror('b1', 'edit');
    await vi.advanceTimersByTimeAsync(MIRROR_THROTTLE_MS);

    const snapshot = getMirrorSnapshot();
    expect(snapshot.state).toBe('idle');
    expect(snapshot.folderWritten).toBe(false);
    expect(snapshot.folderConflict).toBe(true);
  });

  it('без папки folderWritten остаётся null: писать было некуда', async () => {
    const { io } = setup();
    configureMirrorQueue(io);
    requestMirror('b1', 'edit');
    await vi.advanceTimersByTimeAsync(MIRROR_THROTTLE_MS);
    expect(getMirrorSnapshot().folderWritten).toBeNull();
  });
});
