import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MIRROR_DB_TIMEOUT_MS,
  clearDirectoryHandle,
  getDirectoryHandle,
  isMirrorHandleStorageAvailable,
  saveDirectoryHandle,
} from '../storage/mirrorHandleStore';
import type { MirrorDirHandle } from '../storage/mirrorTypes';

/**
 * Зависший IndexedDB — названная ошибка, а не тишина.
 *
 * `indexedDB.open` умеет не ответить вовсе: заблокированная база, другое окно с
 * открытой версией, приватный режим. Без таймаута это выглядело как «нажал
 * «Выбрать папку», выбрал — и ничего не произошло»: промис не завершался, и
 * причина не появлялась ни в строке, ни в журнале. Тест подставляет запрос,
 * который не отвечает никогда, и требует исхода по таймауту.
 */

const HANDLE = {
  name: 'Рукописи',
  kind: 'directory',
  getDirectoryHandle: async () => {
    throw new Error('не вызывается');
  },
  getFileHandle: async () => {
    throw new Error('не вызывается');
  },
  removeEntry: async () => undefined,
} as unknown as MirrorDirHandle;

beforeEach(() => {
  vi.useFakeTimers();
  // Запрос, который никогда не позовёт ни `onsuccess`, ни `onerror`.
  vi.stubGlobal('indexedDB', { open: () => ({}) as unknown as IDBOpenDBRequest });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('mirrorHandleStore и зависший IndexedDB', () => {
  it('запись handle отклоняется по таймауту, а не висит вечно', async () => {
    const pending = saveDirectoryHandle(HANDLE);
    await vi.advanceTimersByTimeAsync(MIRROR_DB_TIMEOUT_MS + 10);

    await expect(pending).resolves.toBe(false);
  });

  it('чтение handle по таймауту отдаёт `null`: папка считается невыбранной', async () => {
    const pending = getDirectoryHandle();
    await vi.advanceTimersByTimeAsync(MIRROR_DB_TIMEOUT_MS + 10);

    await expect(pending).resolves.toBeNull();
  });

  it('очистка по таймауту завершается, а не держит вызывающий слой', async () => {
    const pending = clearDirectoryHandle();
    await vi.advanceTimersByTimeAsync(MIRROR_DB_TIMEOUT_MS + 10);

    await expect(pending).resolves.toBeUndefined();
  });

  it('без IndexedDB запись сразу отвечает `false`, без ожидания', async () => {
    vi.stubGlobal('indexedDB', undefined);
    expect(isMirrorHandleStorageAvailable()).toBe(false);

    await expect(saveDirectoryHandle(HANDLE)).resolves.toBe(false);
    await expect(getDirectoryHandle()).resolves.toBeNull();
  });
});
