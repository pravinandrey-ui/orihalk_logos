import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useBookStore } from '../useBookStore';
import { useSyncStore } from '../useSyncStore';
import {
  markBookDeletedForSync,
  readSyncState,
  serializeSyncBook,
  serializeSyncPackage,
  syncBookFileName,
  syncFingerprint,
  toSyncBookFile,
  writeSyncState,
} from '../../utils/sync';
import { getBookById, getBookList, saveBookToStorage } from '../../utils/storage';
import { makeBook } from '../../test/factories';
import { stubWebStorage } from '../../test/helpers/storage';
import { registerContentFlusher } from '../../utils/pendingEdits';
import type { MirrorDirHandle } from '../../utils/storage/mirrorTypes';

const mocks = vi.hoisted(() => ({
  handle: null as unknown,
  permission: 'granted' as 'granted' | 'prompt' | 'denied' | 'unknown',
}));

vi.mock('../../utils/syncFolder', async importOriginal => {
  const actual = await importOriginal<typeof import('../../utils/syncFolder')>();
  return {
    ...actual,
    getSyncFolderHandle: vi.fn(async () => mocks.handle),
    querySyncPermission: vi.fn(async () => mocks.permission),
    saveSyncFolderHandle: vi.fn(async () => true),
  };
});

function fakeFolder(files: Map<string, string> = new Map()) {
  const handle = {
    name: 'sync-folder',
    kind: 'directory',
    async *entries() {
      for (const name of files.keys()) yield [name, { kind: 'file' as const }] as const;
    },
    async getFileHandle(name: string, options?: { create?: boolean }) {
      if (!files.has(name)) {
        if (!options?.create) {
          const error = new Error('not found');
          error.name = 'NotFoundError';
          throw error;
        }
        files.set(name, '');
      }
      return {
        name,
        kind: 'file' as const,
        async getFile() {
          const value = files.get(name) ?? '';
          return { text: async () => value, size: value.length };
        },
        async createWritable() {
          let buffer = '';
          return {
            async write(chunk: string) {
              buffer += chunk;
            },
            async truncate(length: number) {
              buffer = buffer.slice(0, length);
            },
            async close() {
              files.set(name, buffer);
            },
          };
        },
      };
    },
    async getDirectoryHandle() {
      throw new Error('not used');
    },
  };
  return { handle: handle as unknown as MirrorDirHandle, files };
}

beforeEach(() => {
  stubWebStorage();
  useBookStore.setState({ currentBook: null, bookList: [], lastQuotaError: null });
  useSyncStore.setState({
    status: 'idle',
    error: null,
    conflicts: [],
    hasHandle: false,
    lastSyncAt: null,
  });
  registerContentFlusher(null);
});

describe('useSyncStore: папка синхронизации', () => {
  it('забирает новую книгу, появившуюся в папке с другого устройства', async () => {
    const remote = makeBook({ id: 'remote-book', title: 'Книга с другого ПК' });
    const files = new Map([[syncBookFileName(remote.id), serializeSyncBook(remote, 'device-2')]]);
    mocks.handle = fakeFolder(files).handle;

    await useSyncStore.getState().syncNow('manual');

    const imported = getBookById('remote-book');
    expect(imported?.title).toBe('Книга с другого ПК');
    expect(useBookStore.getState().bookList.some(meta => meta.id === 'remote-book')).toBe(true);
    expect(readSyncState().lastSynced['remote-book']).toBe(syncFingerprint(remote));
  });

  it('не воскрешает локально удалённую книгу из общей папки', async () => {
    const local = useBookStore.getState().createNewBook('Удаляемая', 'Мистика', 'Идея');
    const files = new Map<string, string>();
    mocks.handle = fakeFolder(files).handle;

    await useSyncStore.getState().syncNow('manual');
    expect(files.has(syncBookFileName(local.id))).toBe(true);

    useBookStore.getState().deleteBook(local.id);
    expect(getBookList().some(meta => meta.id === local.id)).toBe(false);
    await useSyncStore.getState().syncNow('manual');

    expect(getBookById(local.id)).toBeNull();
    expect(useBookStore.getState().bookList.some(meta => meta.id === local.id)).toBe(false);
  });

  it('перед применением входящей книги сбрасывает отложенный ввод редактора', async () => {
    const created = useBookStore.getState().createNewBook('Моя', 'Мистика', 'Идея');
    const chapterId = created.chapters[0].id;
    useBookStore.getState().updateChapterContent(chapterId, 'старый текст');
    const local = useBookStore.getState().currentBook!;
    const remote = {
      ...local,
      chapters: local.chapters.map(chapter => ({ ...chapter, content: 'удалённая правка' })),
    };
    const files = new Map([
      [syncBookFileName(local.id), serializeSyncBook(remote, 'device-2')],
    ]);
    mocks.handle = fakeFolder(files).handle;
    writeSyncState({
      deviceId: 'device-1',
      lastSynced: { [local.id]: syncFingerprint(local) },
    });

    let calls = 0;
    registerContentFlusher(() => {
      calls += 1;
      if (calls === 2) {
        useBookStore.getState().updateChapterContent(chapterId, 'локальная свежая правка');
      }
    });

    await useSyncStore.getState().syncNow('manual');

    const current = useBookStore.getState().currentBook!;
    expect(current.chapters[0].content).toBe('локальная свежая правка');
    expect(useSyncStore.getState().conflicts).toHaveLength(1);
  });

  it('сохраняет локальную дневную бухгалтерию при применении входящей книги', () => {
    const local = makeBook({
      id: 'accounting-book',
      dailyProgress: { day: '2026-12-16', startChars: 100, chapterStartChars: { c1: 10 } },
      dailyHistory: { '2026-12-15': 500 },
      dailyChapterHistory: { '2026-12-15': { c1: 500 } },
    });
    saveBookToStorage(local);
    useBookStore.setState({ currentBook: local, bookList: getBookList() });
    const incoming = {
      ...local,
      title: 'Обновлённая версия',
      dailyProgress: { day: '2026-12-17', startChars: 9999 },
      dailyHistory: { '2026-12-16': 12345 },
      dailyChapterHistory: { '2026-12-16': { c1: 12345 } },
    };

    expect(useBookStore.getState().applySyncedBook(incoming)).toBe(true);

    const stored = getBookById(local.id)!;
    expect(stored.title).toBe('Обновлённая версия');
    expect(stored.dailyProgress).toEqual(local.dailyProgress);
    expect(stored.dailyHistory).toEqual(local.dailyHistory);
    expect(stored.dailyChapterHistory).toEqual(local.dailyChapterHistory);
  });
});

describe('useSyncStore: ручной пакет', () => {
  it('не отмечает книгу синхронизированной, если сохранить её не удалось', async () => {
    const remote = makeBook({ id: 'package-book', title: 'Из пакета' });
    const text = serializeSyncPackage([toSyncBookFile(remote, 'device-2')], 'device-2');
    vi.spyOn(useBookStore.getState(), 'applySyncedBook').mockReturnValue(false);

    const result = await useSyncStore.getState().importPackage(text);

    expect(result.ok).toBe(false);
    expect(result.received).toBe(0);
    expect(result.error).toBeTruthy();
    expect(readSyncState().lastSynced['package-book']).toBeUndefined();
  });

  it('явный импорт пакета снимает локальное удаление и сохраняет отметку синхронизации', async () => {
    markBookDeletedForSync('package-new');
    const remote = makeBook({ id: 'package-new', title: 'Возвращённая' });
    const text = serializeSyncPackage([toSyncBookFile(remote, 'device-2')], 'device-2');

    const result = await useSyncStore.getState().importPackage(text);

    expect(result.ok).toBe(true);
    expect(result.received).toBe(1);
    const state = readSyncState();
    expect(state.lastSynced['package-new']).toBe(syncFingerprint(remote));
    expect(state.deleted?.['package-new']).toBeUndefined();
    expect(getBookById('package-new')?.title).toBe('Возвращённая');
  });
});
