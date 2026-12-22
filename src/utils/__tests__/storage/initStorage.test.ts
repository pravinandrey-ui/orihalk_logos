import { describe, it, expect, afterEach } from 'vitest';
import {
  createMemoryDriver,
  getStorageBackend,
  getStorageInitResult,
  initStorage,
  resetStorage,
} from '../../storage/index';
import { cacheGet, isCacheActive } from '../../storage/memoryCache';
import { saveBookToStorage } from '../../storage';
import type { StorageDriver } from '../../storage/types';
import { makeBook } from '../../../test/factories';
import { makeUnavailableDriver } from './fakeDriver';

/**
 * Boot хранилища: выбор драйвера, гидратация кэша и фолбэк.
 *
 * `initStorage` мемоизирован (в приложении вызывается ровно один раз до импорта
 * сторов), поэтому между тестами сбрасываем его через `resetStorage`.
 */

afterEach(() => {
  resetStorage();
});

describe('initStorage', () => {
  it('выбирает переданный драйвер, гидратирует кэш и сообщает результат', async () => {
    const driver = createMemoryDriver();
    await driver.setMany([{ key: 'theme', value: 'dark' }]);

    const result = await initStorage({ driver });

    expect(result.driverId).toBe('memory');
    expect(getStorageBackend()).toBe('memory');
    expect(getStorageInitResult()).toEqual(result);
    // Кэш активен и уже наполнен — сторы читают состояние синхронно.
    expect(isCacheActive()).toBe(true);
    expect(cacheGet('theme')).toBe('dark');
  });

  it('откатывается на драйвер в памяти, если переданный недоступен', async () => {
    const result = await initStorage({ driver: makeUnavailableDriver('indexeddb') });

    expect(result.driverId).toBe('memory');
    expect(result.degraded).toBe('memory-fallback');
    expect(result.error).toContain('недоступно');
    expect(getStorageBackend()).toBe('memory');
    expect(isCacheActive()).toBe(true);
  });

  it('при ошибке чтения драйвера не даёт перезаписать данные', async () => {
    const driver: StorageDriver = {
      ...createMemoryDriver(),
      id: 'memory',
      async getAll() {
        throw new Error('не удалось прочитать');
      },
    };

    const result = await initStorage({ driver });

    expect(result.driverId).toBe('memory');
    expect(result.degraded).toBe('storage-unreadable');
    expect(result.error).toContain('Запись остановлена');
    const saved = saveBookToStorage(makeBook());
    expect(saved.success).toBe(false);
    expect(saved.error).toContain('Запись остановлена');
  });

  it('возвращает тот же результат при повторном вызове (мемоизация)', async () => {
    const first = await initStorage({ driver: createMemoryDriver() });
    const second = await initStorage();

    expect(second).toBe(first);
  });
});
