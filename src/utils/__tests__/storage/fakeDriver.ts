import type { DriverId, StorageDriver, StorageEntry } from '../../storage/types';
import { isRecordEmulationKey } from '../../storage/recordKeys';

/**
 * Фейковый in-memory драйвер для юнит-тестов слоя хранения.
 *
 * Node/jsdom не имеют IndexedDB, поэтому контракт `StorageDriver` проверяем на
 * фейке (без новых devDeps), а реальную IndexedDB — E2E в Playwright. Драйвер
 * ведёт журнал батчей (`writes`) и умеет имитировать отказ записи (квота,
 * недоступный диск), чтобы проверить возврат записей в очередь.
 */
export interface FakeDriver extends StorageDriver {
  data: Map<string, string>;
  /** Батчи, дошедшие до драйвера (по одному на `flush`). */
  writes: StorageEntry[][];
  removals: string[];
  failWrites: boolean;
  /**
   * Падают только записи нормализованной книги (ключи KV-эмуляции), а обычные
   * KV-записи и удаления проходят. Так проверяется порядок «сначала записи
   * книги, потом удаление монолита»: при общем `failWrites` удаление тоже
   * падало бы и маскировало гонку.
   */
  failRecordWrites: boolean;
}

export function makeFakeDriver(id: DriverId = 'memory'): FakeDriver {
  const driver: FakeDriver = {
    id,
    capabilities: { persistent: true, quotaAware: false, transactional: true },
    data: new Map<string, string>(),
    writes: [],
    removals: [],
    failWrites: false,
    failRecordWrites: false,

    async getAllKeys() {
      return Array.from(driver.data.keys());
    },

    async getAll() {
      return Array.from(driver.data, ([key, value]) => ({ key, value }));
    },

    async get(key) {
      return driver.data.get(key) ?? null;
    },

    async setMany(entries) {
      const onlyRecords =
        entries.length > 0 && entries.every(entry => isRecordEmulationKey(entry.key));
      if (driver.failWrites || (driver.failRecordWrites && onlyRecords))
        throw new Error('The quota has been exceeded.');
      driver.writes.push(entries.map(entry => ({ ...entry })));
      for (const entry of entries) driver.data.set(entry.key, entry.value);
    },

    async remove(key) {
      if (driver.failWrites) throw new Error('The quota has been exceeded.');
      driver.removals.push(key);
      driver.data.delete(key);
    },

    async clear() {
      driver.data.clear();
    },

    async estimate() {
      return { usage: 0, quota: 0 };
    },
  };

  return driver;
}

/** Драйвер, у которого «нет доступа»: нужен для проверки выбора с фолбэком. */
export function makeUnavailableDriver(id: DriverId = 'indexeddb'): StorageDriver {
  const fail = async () => {
    throw new Error('Хранилище недоступно');
  };
  return {
    id,
    capabilities: { persistent: false, quotaAware: false, transactional: false },
    getAllKeys: fail,
    getAll: fail,
    get: fail,
    setMany: fail,
    remove: fail,
    clear: fail,
  };
}
