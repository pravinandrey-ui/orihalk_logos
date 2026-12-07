/**
 * Хранилище `FileSystemDirectoryHandle` выбранной автором папки.
 *
 * Handle **нельзя** сохранить в localStorage: он не сериализуется в строку.
 * Единственное место, где он переживает перезагрузку, — IndexedDB (structured
 * clone). Поэтому отдельная база `orichalc-mirror` с одним хранилищем
 * `handles`: основное хранилище приложения остаётся нетронутым, а страж
 * `storageKeysCoverage` его не видит — в `docs/STORAGE.md` это зафиксировано
 * явно.
 *
 * Разрешение после перезапуска браузер может вернуть в состоянии `prompt`:
 * тогда запись в папку молча не делается, а интерфейс предлагает кнопку
 * «Разрешить доступ» — запрос разрешения возможен только из жеста.
 */
import { reportError } from '../errorReporter';
import type { MirrorDirHandle } from './mirrorTypes';

const MIRROR_DB_NAME = 'orichalc-mirror';
const MIRROR_DB_VERSION = 1;
const MIRROR_HANDLE_STORE = 'handles';
/** Ключ записи: папка зеркала одна на устройство. */
const FOLDER_KEY = 'folder';

/**
 * Предел ожидания IndexedDB.
 *
 * `indexedDB.open` умеет не ответить вовсе (заблокированная база, чужое окно с
 * открытой версией, сбой приватного режима). Без таймаута это выглядит как
 * «нажал «Выбрать папку», выбрал — и ничего не произошло», поэтому зависание
 * превращается в названную ошибку с текстом, а вызывающий слой показывает её
 * инлайном.
 */
export const MIRROR_DB_TIMEOUT_MS = 4000;

function withTimeout<T>(operation: Promise<T>, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`IndexedDB не ответила за ${MIRROR_DB_TIMEOUT_MS} мс: ${what}`));
    }, MIRROR_DB_TIMEOUT_MS);
    operation.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      error => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

type PermissionMode = 'read' | 'readwrite';
export type PermissionSnapshot = 'granted' | 'denied' | 'prompt' | 'unknown';

/** Доступен ли IndexedDB — без него папку выбрать можно, сохранить нельзя. */
export function isMirrorHandleStorageAvailable(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isMirrorHandleStorageAvailable()) {
      reject(new Error('IndexedDB недоступна: handle папки сохранить негде'));
      return;
    }
    const request = indexedDB.open(MIRROR_DB_NAME, MIRROR_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(MIRROR_HANDLE_STORE)) {
        db.createObjectStore(MIRROR_HANDLE_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Не удалось открыть IndexedDB'));
  });
}

function runRequest<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return new Promise((resolve, reject) => {
    let request: IDBRequest<T>;
    try {
      const transaction = db.transaction(MIRROR_HANDLE_STORE, mode);
      request = run(transaction.objectStore(MIRROR_HANDLE_STORE));
    } catch (error) {
      reject(error);
      return;
    }
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Операция IndexedDB не удалась'));
  });
}

/** Сохранить выбранную папку (structured clone переживает перезагрузку). */
export async function saveDirectoryHandle(handle: MirrorDirHandle): Promise<boolean> {
  let db: IDBDatabase | null = null;
  try {
    db = await withTimeout(openDb(), 'открытие базы папки');
    await withTimeout(
      runRequest(db, 'readwrite', store => store.put(handle, FOLDER_KEY)),
      'запись handle папки'
    );
    return true;
  } catch (error) {
    reportError(error, 'storage:mirror-handle-save', { silent: true });
    return false;
  } finally {
    db?.close();
  }
}

/** Прочитать сохранённую папку; `null` — автор её не выбирал или IDB недоступна. */
export async function getDirectoryHandle(): Promise<MirrorDirHandle | null> {
  if (!isMirrorHandleStorageAvailable()) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await withTimeout(openDb(), 'открытие базы папки');
    const stored = await withTimeout(
      runRequest<unknown>(db, 'readonly', store => store.get(FOLDER_KEY)),
      'чтение handle папки'
    );
    if (!stored || typeof stored !== 'object') return null;
    const candidate = stored as Partial<MirrorDirHandle>;
    // Проверяем форму: в базе мог оказаться мусор от прошлой версии.
    return candidate.kind === 'directory' &&
      typeof candidate.getFileHandle === 'function' &&
      typeof candidate.getDirectoryHandle === 'function'
      ? (candidate as MirrorDirHandle)
      : null;
  } catch (error) {
    reportError(error, 'storage:mirror-handle-read', { silent: true });
    return null;
  } finally {
    db?.close();
  }
}

/** Отключить папку: зеркало в OPFS остаётся, запись в папку прекращается. */
export async function clearDirectoryHandle(): Promise<void> {
  if (!isMirrorHandleStorageAvailable()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await withTimeout(openDb(), 'открытие базы папки');
    await withTimeout(
      runRequest(db, 'readwrite', store => store.delete(FOLDER_KEY)),
      'удаление handle папки'
    );
  } catch (error) {
    reportError(error, 'storage:mirror-handle-clear', { silent: true });
  } finally {
    db?.close();
  }
}

/**
 * Проверка разрешения **без** запроса: её можно делать в любой момент.
 * `unknown` — браузер не умеет спрашивать (OPFS, старые сборки) — считаем, что
 * доступ есть.
 */
export async function queryFolderPermission(
  handle: MirrorDirHandle,
  mode: PermissionMode = 'readwrite'
): Promise<PermissionSnapshot> {
  if (typeof handle.queryPermission !== 'function') return 'unknown';
  try {
    return await handle.queryPermission({ mode });
  } catch {
    return 'unknown';
  }
}

/**
 * Запрос разрешения — только по жесту пользователя (кнопки «Разрешить доступ»
 * и «Выбрать папку…»). Возвращает `true`, если доступ есть.
 */
export async function ensurePermission(
  handle: MirrorDirHandle,
  mode: PermissionMode = 'readwrite'
): Promise<boolean> {
  const current = await queryFolderPermission(handle, mode);
  if (current === 'granted' || current === 'unknown') return true;
  if (typeof handle.requestPermission !== 'function') return false;
  try {
    return (await handle.requestPermission({ mode })) === 'granted';
  } catch {
    return false;
  }
}
