import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { zustandStorage } from '../../storage/zustandStorage';
import {
  attachDriver,
  detachDriver,
  flushMemoryCache,
  hydrateCache,
} from '../../storage/memoryCache';
import { STORAGE_KEYS } from '../../storageKeys';
import { makeFakeDriver, type FakeDriver } from './fakeDriver';

/**
 * Адаптер `zustand/persist` над общим слоем хранения: сторы (`useLibraryStore`,
 * `usePipelineStore`, `useApiStatsStore`) читают синхронно из кэша, а запись
 * уходит в драйвер отложенно — ровно как у остальных доменов.
 */

let driver: FakeDriver;

beforeEach(() => {
  driver = makeFakeDriver();
  attachDriver(driver);
  hydrateCache([]);
});

afterEach(() => {
  detachDriver();
});

describe('zustandStorage', () => {
  it('возвращает null для отсутствующего ключа', () => {
    expect(zustandStorage.getItem(STORAGE_KEYS.library)).toBeNull();
  });

  it('пишет и читает состояние через слой хранения', async () => {
    const raw = JSON.stringify({ state: { overlay: { customGenres: [] } }, version: 3 });

    zustandStorage.setItem(STORAGE_KEYS.library, raw);

    // Чтение — синхронное, из памяти: гидратация стора не может «не успеть».
    expect(zustandStorage.getItem(STORAGE_KEYS.library)).toBe(raw);
    expect(driver.data.has(STORAGE_KEYS.library)).toBe(false);

    await flushMemoryCache();
    expect(driver.data.get(STORAGE_KEYS.library)).toBe(raw);
  });

  it('удаляет состояние', async () => {
    zustandStorage.setItem('key', 'value');
    await flushMemoryCache();

    zustandStorage.removeItem('key');

    expect(zustandStorage.getItem('key')).toBeNull();
    await flushMemoryCache();
    expect(driver.data.has('key')).toBe(false);
  });

  it('видит значения, записанные до старта (гидратация драйвера)', async () => {
    const driver2 = makeFakeDriver();
    await driver2.setMany([{ key: 'persisted', value: '{"a":1}' }]);
    attachDriver(driver2);
    hydrateCache(await driver2.getAll());

    expect(zustandStorage.getItem('persisted')).toBe('{"a":1}');
  });
});
