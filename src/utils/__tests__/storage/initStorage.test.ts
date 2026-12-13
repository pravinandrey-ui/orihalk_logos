import { describe, it, expect, afterEach } from 'vitest';
import {
  createMemoryDriver,
  getStorageBackend,
  getStorageInitResult,
  initStorage,
  resetStorage,
} from '../../storage/index';
import { cacheGet, isCacheActive } from '../../storage/memoryCache';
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
    expect(getStorageBackend()).toBe('memory');
    expect(isCacheActive()).toBe(true);
  });

  it('возвращает тот же результат при повторном вызове (мемоизация)', async () => {
    const first = await initStorage({ driver: createMemoryDriver() });
    const second = await initStorage();

    expect(second).toBe(first);
  });
});
