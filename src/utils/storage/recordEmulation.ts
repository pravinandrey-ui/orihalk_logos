/**
 * Эмуляция `RecordStoreApi` поверх KV-методов драйвера.
 *
 * Нужна фолбэк-драйверам (localStorage, память) и тестовым фейкам: контракт
 * записей один, а хранят они строки с префиксом. IndexedDB использует
 * нативные object stores и эту эмуляцию не подключает.
 */
import {
  RECORD_EMULATION_PREFIX,
  RECORD_KEY_SEPARATOR,
  emulatedRecordKvKey,
  isRecordEmulationKey,
} from './recordKeys';
import type { RecordStoreApi, RecordStoreId, StorageDriver, StorageEntry } from './types';

function storePrefix(store: RecordStoreId): string {
  return `${RECORD_EMULATION_PREFIX}${store}${RECORD_KEY_SEPARATOR}`;
}

function stripPrefix(store: RecordStoreId, kvKey: string, value: string): StorageEntry {
  return { key: kvKey.slice(storePrefix(store).length), value };
}

export function createEmulatedRecordStore(driver: StorageDriver): RecordStoreApi {
  return {
    async list(store) {
      const prefix = storePrefix(store);
      const all = await driver.getAll();
      const entries: StorageEntry[] = [];
      for (const entry of all) {
        if (!entry.key.startsWith(prefix)) continue;
        entries.push(stripPrefix(store, entry.key, entry.value));
      }
      return entries;
    },

    async listScope(store, scopeKey) {
      const prefix = storePrefix(store);
      const scopePrefix = `${scopeKey}${RECORD_KEY_SEPARATOR}`;
      const keys = await driver.getAllKeys();
      const entries: StorageEntry[] = [];
      for (const kvKey of keys) {
        if (!kvKey.startsWith(prefix)) continue;
        const key = kvKey.slice(prefix.length);
        if (key !== scopeKey && !key.startsWith(scopePrefix)) continue;
        const value = await driver.get(kvKey);
        if (value !== null) entries.push({ key, value });
      }
      return entries;
    },

    async get(store, key) {
      return driver.get(emulatedRecordKvKey(store, key));
    },

    async getMany(store, keys) {
      const entries: StorageEntry[] = [];
      for (const key of keys) {
        const value = await driver.get(emulatedRecordKvKey(store, key));
        if (value !== null) entries.push({ key, value });
      }
      return entries;
    },

    async putMany(store, entries) {
      if (entries.length === 0) return;
      await driver.setMany(
        entries.map(entry => ({ key: emulatedRecordKvKey(store, entry.key), value: entry.value }))
      );
    },

    async removeMany(store, keys) {
      for (const key of keys) await driver.remove(emulatedRecordKvKey(store, key));
    },

    async removeScope(store, scopeKey) {
      const prefix = storePrefix(store);
      const all = await driver.getAllKeys();
      for (const kvKey of all) {
        if (!kvKey.startsWith(prefix)) continue;
        const key = kvKey.slice(prefix.length);
        if (key === scopeKey || key.startsWith(`${scopeKey}${RECORD_KEY_SEPARATOR}`)) {
          await driver.remove(kvKey);
        }
      }
    },
  };
}

/** Все KV-записи, которые в реальности являются эмуляцией записей. */
export function isEmulatedRecordEntry(entry: StorageEntry): boolean {
  return isRecordEmulationKey(entry.key);
}
