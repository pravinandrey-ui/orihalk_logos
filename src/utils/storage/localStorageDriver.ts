import type { StorageDriver, StorageEntry } from './types';

/**
 * Драйвер localStorage: фолбэк для приватного режима и старых браузеров.
 * Синхронный по природе, но приведён к асинхронному контракту `StorageDriver` —
 * так драйверы взаимозаменяемы.
 *
 * Перенос записей из localStorage в IndexedDB живёт отдельно
 * (`storage/localStorageImport.ts`): драйвер читает только то, что в нём лежит,
 * и ничего не знает про прошлые версии приложения.
 */

function localStore(): Storage | null {
  try {
    return localStorage ?? null;
  } catch {
    return null;
  }
}

/** Хранилище доступно и переживает запись (приватный режим Safari пишет «мимо»). */
export function isLocalStorageAvailable(): boolean {
  try {
    const store = localStore();
    if (!store) return false;
    const probe = '__orichalc_logos_storage_probe__';
    store.setItem(probe, '1');
    store.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

export function createLocalStorageDriver(): StorageDriver {
  return {
    id: 'localstorage',
    capabilities: { persistent: true, quotaAware: false, transactional: false },

    async getAllKeys() {
      const store = localStore();
      if (!store) return [];
      const result: string[] = [];
      try {
        for (let i = 0; i < store.length; i += 1) {
          const key = store.key(i);
          if (key !== null) result.push(key);
        }
      } catch {
        return result;
      }
      return result;
    },

    async getAll() {
      const entries: StorageEntry[] = [];
      for (const key of await this.getAllKeys()) {
        const value = localStore()?.getItem(key);
        if (value !== null && value !== undefined) entries.push({ key, value });
      }
      return entries;
    },

    async get(key) {
      try {
        return localStore()?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },

    async setMany(entries) {
      const store = localStore();
      if (!store) throw new Error('localStorage недоступен');
      for (const entry of entries) store.setItem(entry.key, entry.value);
    },

    async remove(key) {
      try {
        localStore()?.removeItem(key);
      } catch {
        /* хранилище недоступно — удалять нечего */
      }
    },

    async clear() {
      try {
        localStore()?.clear();
      } catch {
        /* нечего чистить */
      }
    },
  };
}
