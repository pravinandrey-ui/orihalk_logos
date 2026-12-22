import { reportError } from './errorReporter';
import { MAX_SYNC_FILE_BYTES } from './sync';
import type { MirrorDirHandle, MirrorFileHandle } from './storage/mirrorTypes';

const SYNC_DB = 'orichalc-sync';
const SYNC_STORE = 'handles';
const SYNC_KEY = 'sync-folder';

type PermissionMode = 'read' | 'readwrite';
export type SyncPermission = 'granted' | 'denied' | 'prompt' | 'unknown';

function idbAvailable(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!idbAvailable()) {
      reject(new Error('IndexedDB недоступна'));
      return;
    }
    const request = indexedDB.open(SYNC_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SYNC_STORE)) db.createObjectStore(SYNC_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Не удалось открыть IndexedDB'));
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(SYNC_STORE, mode);
      const request = action(tx.objectStore(SYNC_STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Операция IndexedDB не удалась'));
    });
  } finally {
    db.close();
  }
}

export async function saveSyncFolderHandle(handle: MirrorDirHandle): Promise<boolean> {
  try {
    await run('readwrite', store => store.put(handle, SYNC_KEY));
    return true;
  } catch (error) {
    reportError(error, 'sync:handle-save', { silent: true });
    return false;
  }
}

export async function getSyncFolderHandle(): Promise<MirrorDirHandle | null> {
  if (!idbAvailable()) return null;
  try {
    const stored = await run<unknown>('readonly', store => store.get(SYNC_KEY));
    if (!stored || typeof stored !== 'object') return null;
    const handle = stored as Partial<MirrorDirHandle>;
    return handle.kind === 'directory' &&
      typeof handle.getFileHandle === 'function' &&
      typeof handle.getDirectoryHandle === 'function'
      ? (handle as MirrorDirHandle)
      : null;
  } catch (error) {
    reportError(error, 'sync:handle-read', { silent: true });
    return null;
  }
}

export async function clearSyncFolderHandle(): Promise<void> {
  if (!idbAvailable()) return;
  try {
    await run('readwrite', store => store.delete(SYNC_KEY));
  } catch (error) {
    reportError(error, 'sync:handle-clear', { silent: true });
  }
}

export async function querySyncPermission(
  handle: MirrorDirHandle,
  mode: PermissionMode = 'readwrite'
): Promise<SyncPermission> {
  if (typeof handle.queryPermission !== 'function') return 'unknown';
  try {
    return await handle.queryPermission({ mode });
  } catch {
    return 'unknown';
  }
}

export async function ensureSyncPermission(
  handle: MirrorDirHandle,
  mode: PermissionMode = 'readwrite'
): Promise<boolean> {
  const current = await querySyncPermission(handle, mode);
  if (current === 'granted' || current === 'unknown') return true;
  if (typeof handle.requestPermission !== 'function') return false;
  try {
    return (await handle.requestPermission({ mode })) === 'granted';
  } catch {
    return false;
  }
}

type PickerScope = {
  showDirectoryPicker?: (options?: {
    mode?: 'read' | 'readwrite';
    id?: string;
  }) => Promise<MirrorDirHandle>;
};

/** Выбрать папку синхронизации можно только из жеста пользователя. */
export async function pickSyncFolder(): Promise<MirrorDirHandle | null> {
  if (typeof window === 'undefined') return null;
  const picker = (window as unknown as PickerScope).showDirectoryPicker;
  if (typeof picker !== 'function') return null;
  try {
    return await picker({ mode: 'readwrite', id: 'orihalc-sync-folder' });
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') return null;
    reportError(error, 'sync:pick-folder', { silent: true });
    return null;
  }
}

/** Результат чтения файла синхронизации: отсутствие файла ≠ ошибка чтения. */
export type SyncReadResult =
  | { status: 'ok'; content: string }
  | { status: 'missing' }
  | { status: 'error'; message: string };

export interface SyncFolderAdapter {
  label: string;
  list(): Promise<string[]>;
  read(name: string): Promise<SyncReadResult>;
  write(name: string, content: string): Promise<void>;
  remove(name: string): Promise<void>;
}

async function writeAtomic(handle: MirrorFileHandle, content: string): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(content);
  if (writable.truncate) await writable.truncate(content.length);
  await writable.close();
}

/** Адаптер выбранной папки для движка синхронизации. */
export function folderSyncAdapter(handle: MirrorDirHandle): SyncFolderAdapter {
  return {
    label: handle.name,
    async list() {
      if (typeof handle.entries !== 'function') return [];
      const names: string[] = [];
      for await (const [name, entry] of handle.entries()) {
        if (entry.kind === 'file' && name.startsWith('orihalc-sync-book-')) names.push(name);
      }
      return names;
    },
    async read(name) {
      let file: MirrorFileHandle;
      try {
        file = await handle.getFileHandle(name);
      } catch (error) {
        const code = (error as { name?: string })?.name;
        if (code === 'NotFoundError') return { status: 'missing' };
        return {
          status: 'error',
          message: (error as { message?: string })?.message || 'Не удалось открыть файл синхронизации',
        };
      }
      if (!file.getFile) {
        return { status: 'error', message: 'Файл синхронизации недоступен для чтения' };
      }
      try {
        const opened = await file.getFile();
        if (typeof opened.size === 'number' && opened.size > MAX_SYNC_FILE_BYTES) {
          return {
            status: 'error',
            message: 'Файл синхронизации слишком большой (максимум 64 МиБ)',
          };
        }
        const content = await opened.text();
        if (content.length > MAX_SYNC_FILE_BYTES) {
          return {
            status: 'error',
            message: 'Файл синхронизации слишком большой (максимум 64 МиБ)',
          };
        }
        return { status: 'ok', content };
      } catch (error) {
        return {
          status: 'error',
          message: (error as { message?: string })?.message || 'Не удалось прочитать файл синхронизации',
        };
      }
    },
    async write(name, content) {
      const file = await handle.getFileHandle(name, { create: true });
      await writeAtomic(file, content);
    },
    async remove(name) {
      try {
        await handle.removeEntry(name);
      } catch {
        /* файла уже нет — уборка не ошибка */
      }
    },
  };
}
