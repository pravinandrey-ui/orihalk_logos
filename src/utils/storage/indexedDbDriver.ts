import { BRAND } from '../brand';
import {
  RECORD_SCOPE_MAX,
  decodeRecordKey,
  encodeRecordKey,
} from './recordKeys';
import type {
  RecordStoreApi,
  RecordStoreId,
  StorageDriver,
  StorageEntry,
  StorageEstimate,
} from './types';

/**
 * Драйвер IndexedDB: одна БД `orichalc-logos` (`BRAND.slug`, v2).
 *
 * KV-часть (`kv`) не менялась: настройки, индексы и мелкие записи живут там.
 * Нормализация книги добавила четыре object store: `books` (шапка без текста),
 * `chapters` (текст + хвост журнала), `entities` (Библия), `snapshots` (дельты
 * версий). Ключи составные (`[bookId]`, `[bookId, chapterId]`,
 * `[bookId, chapterId, snapshotId]`) — поэтому удаление книги это диапазон, а не
 * обход всех записей.
 *
 * Имя БД — идентификатор бренда: до ребрендинга она называлась `ai-author`.
 * Переносить оттуда нечего: архивных миграций в приложении нет, а единственный
 * переезд — `storage/localStorageImport.ts` (localStorage текущего бренда).
 */
export const IDB_NAME = BRAND.slug;
const DB_NAME = IDB_NAME;
/**
 * v2 → v3: появился store `assets` (обложки и иллюстрации). Апгрейд аддитивный —
 * цикл по `RECORD_STORE_NAMES` создаёт недостающие store и не трогает данные.
 */
const DB_VERSION = 3;
const STORE_NAME = 'kv';

/** Имена object stores с записями. */
export const RECORD_STORE_NAMES: readonly RecordStoreId[] = [
  'books',
  'chapters',
  'entities',
  'snapshots',
  'assets',
];

/** IndexedDB есть в окружении (jsdom её не имеет — там работает фолбэк). */
export function isIndexedDbAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      for (const name of RECORD_STORE_NAMES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Не удалось открыть IndexedDB'));
    request.onblocked = () => reject(new Error('IndexedDB заблокирована другой вкладкой'));
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Ошибка IndexedDB'));
  });
}

/** Транзакция завершается асинхронно даже после `onsuccess` — ждём `oncomplete`. */
function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Ошибка транзакции IndexedDB'));
    tx.onabort = () => reject(tx.error ?? new Error('Транзакция IndexedDB прервана'));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => Promise<T> | T,
  storeName: string = STORE_NAME
): Promise<T> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const result = await run(store);
    await transactionDone(tx);
    return result;
  } finally {
    db.close();
  }
}

async function estimateQuota(): Promise<StorageEstimate | null> {
  try {
    const storage = navigator?.storage;
    if (!storage?.estimate) return null;
    const { usage, quota } = await storage.estimate();
    return { usage: usage ?? 0, quota: quota ?? 0 };
  } catch {
    return null;
  }
}

/** Строковый ключ кэша/эмуляции → составной ключ IndexedDB. */
function toIdbKey(key: string): IDBValidKey {
  const parts = decodeRecordKey(key);
  return parts.length === 1 ? [parts[0]] : parts;
}

function fromIdbKey(key: IDBValidKey): string {
  if (Array.isArray(key)) return encodeRecordKey(key.map(String));
  return String(key);
}

function createRecordStores(): RecordStoreApi {
  return {
    async list(store) {
      return withStore('readonly', async objectStore => {
        const keys = await requestToPromise<IDBValidKey[]>(
          objectStore.getAllKeys() as IDBRequest<IDBValidKey[]>
        );
        const values = await requestToPromise<unknown[]>(
          objectStore.getAll() as IDBRequest<unknown[]>
        );
        const entries: StorageEntry[] = [];
        for (let index = 0; index < keys.length; index += 1) {
          const value = values[index];
          if (typeof value === 'string') {
            entries.push({ key: fromIdbKey(keys[index]), value });
          }
        }
        return entries;
      }, store);
    },

    async listScope(store, scopeKey) {
      return withStore('readonly', async objectStore => {
        const range = IDBKeyRange.bound([scopeKey], [scopeKey, RECORD_SCOPE_MAX]);
        const keys = await requestToPromise<IDBValidKey[]>(
          objectStore.getAllKeys(range) as IDBRequest<IDBValidKey[]>
        );
        const values = await requestToPromise<unknown[]>(
          objectStore.getAll(range) as IDBRequest<unknown[]>
        );
        const entries: StorageEntry[] = [];
        for (let index = 0; index < keys.length; index += 1) {
          const value = values[index];
          if (typeof value === 'string') {
            entries.push({ key: fromIdbKey(keys[index]), value });
          }
        }
        return entries;
      }, store);
    },

    async get(store, key) {
      return withStore('readonly', async objectStore => {
        const value = await requestToPromise<string | undefined>(
          objectStore.get(toIdbKey(key)) as IDBRequest<string | undefined>
        );
        return typeof value === 'string' ? value : null;
      }, store);
    },

    async getMany(store, keys) {
      if (keys.length === 0) return [];
      return withStore('readonly', async objectStore => {
        const entries: StorageEntry[] = [];
        for (const key of keys) {
          const value = await requestToPromise<string | undefined>(
            objectStore.get(toIdbKey(key)) as IDBRequest<string | undefined>
          );
          if (typeof value === 'string') entries.push({ key, value });
        }
        return entries;
      }, store);
    },

    async putMany(store, entries) {
      if (entries.length === 0) return;
      await withStore('readwrite', objectStore => {
        for (const entry of entries) objectStore.put(entry.value, toIdbKey(entry.key));
      }, store);
    },

    async removeMany(store, keys) {
      if (keys.length === 0) return;
      await withStore('readwrite', objectStore => {
        for (const key of keys) objectStore.delete(toIdbKey(key));
      }, store);
    },

    async removeScope(store, scopeKey) {
      await withStore('readwrite', objectStore => {
        objectStore.delete(IDBKeyRange.bound([scopeKey], [scopeKey, RECORD_SCOPE_MAX]));
      }, store);
    },
  };
}

export function createIndexedDbDriver(): StorageDriver {
  const records = createRecordStores();
  return {
    id: 'indexeddb',
    capabilities: { persistent: true, quotaAware: true, transactional: true },
    records,

    async getAllKeys() {
      const keys = await withStore('readonly', store =>
        requestToPromise(store.getAllKeys() as IDBRequest<IDBValidKey[]>)
      );
      return keys.map(key => String(key));
    },

    // Гидратация целиком — одной транзакцией: ключи и значения в одном проходе.
    async getAll() {
      return withStore('readonly', async store => {
        const keys = await requestToPromise(store.getAllKeys() as IDBRequest<IDBValidKey[]>);
        const vals = await requestToPromise(store.getAll() as IDBRequest<unknown[]>);
        const entries: StorageEntry[] = [];
        for (let index = 0; index < keys.length; index += 1) {
          const value = vals[index];
          if (typeof value === 'string') entries.push({ key: String(keys[index]), value });
        }
        return entries;
      });
    },

    async get(key) {
      return withStore('readonly', async store => {
        const value = await requestToPromise(store.get(key) as IDBRequest<string | undefined>);
        return typeof value === 'string' ? value : null;
      });
    },

    async setMany(entries) {
      if (entries.length === 0) return;
      await withStore('readwrite', async store => {
        for (const entry of entries) store.put(entry.value, entry.key);
      });
    },

    async remove(key) {
      await withStore('readwrite', async store => {
        store.delete(key);
      });
    },

    async clear() {
      await withStore('readwrite', async store => {
        store.clear();
      });
      for (const name of RECORD_STORE_NAMES) {
        await withStore('readwrite', async store => {
          store.clear();
        }, name);
      }
    },

    estimate: estimateQuota,
  };
}
