import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  attachDriver,
  cacheGet,
  cacheKeys,
  cacheRemove,
  cacheSet,
  cacheSizeBytes,
  detachDriver,
  flushMemoryCache,
  getCacheWriteState,
  hasPendingWrites,
  hydrateCache,
  isCacheActive,
  recordRemoveScope,
  recordSet,
  subscribeMemoryCache,
} from '../../storage/memoryCache';
import type { RecordStoreApi } from '../../storage/types';
import { chapterRecordKey } from '../../storage/recordKeys';
import { makeFakeDriver, type FakeDriver } from './fakeDriver';

/**
 * In-memory кэш — рантайм-источник правды для всего приложения: читатели ждут
 * синхронный ответ, а драйвер пишется отложенно. Здесь проверяем ровно это
 * разделение: чтение мгновенное, запись — батчем по дебаунсу, ошибка драйвера
 * не теряет данные.
 */

let driver: FakeDriver;

beforeEach(() => {
  driver = makeFakeDriver();
  attachDriver(driver);
});

afterEach(() => {
  // Отцепляем драйвер: очищает таймер и память, чтобы тесты не влияли друг на друга.
  detachDriver();
});

describe('memoryCache: гидратация', () => {
  it('наполняется из драйвера и отдаёт значения синхронно', async () => {
    await driver.setMany([{ key: 'a', value: '1' }]);
    hydrateCache(await driver.getAll());

    expect(cacheGet('a')).toBe('1');
    expect(cacheGet('missing')).toBeNull();
    expect(cacheKeys()).toEqual(['a']);
    // Ключ + значение = 2 символа → 4 байта (UTF-16).
    expect(cacheSizeBytes()).toBe(4);
  });

  it('активен только после подключения драйвера', () => {
    expect(isCacheActive()).toBe(true);

    detachDriver();
    expect(isCacheActive()).toBe(false);
    // Неактивный кэш не принимает запись — вызывающий код идёт напрямую в localStorage.
    expect(cacheSet('a', '1')).toBe(false);
  });
});

describe('memoryCache: отложенная запись', () => {
  it('пишет в память сразу, а в драйвер — после сброса', async () => {
    expect(cacheSet('a', '1')).toBe(true);

    expect(cacheGet('a')).toBe('1');
    // Дебаунс ещё не истёк: в драйвер ничего не ушло.
    expect(driver.data.has('a')).toBe(false);
    expect(hasPendingWrites()).toBe(true);
    expect(getCacheWriteState().pending).toBe(1);

    await flushMemoryCache();

    expect(driver.data.get('a')).toBe('1');
    expect(getCacheWriteState().pending).toBe(0);
  });

  it('схлопывает повторные записи одного ключа в один батч', async () => {
    cacheSet('a', '1');
    cacheSet('a', '2');
    cacheSet('b', '3');

    await flushMemoryCache();

    expect(driver.writes).toHaveLength(1);
    expect(driver.writes[0]).toHaveLength(2);
    expect(driver.data.get('a')).toBe('2');
    expect(driver.data.get('b')).toBe('3');
  });

  it('удаляет ключ из памяти сразу, а из драйвера — при сбросе', async () => {
    await driver.setMany([{ key: 'a', value: '1' }]);
    hydrateCache(await driver.getAll());

    cacheRemove('a');
    expect(cacheGet('a')).toBeNull();
    expect(driver.data.has('a')).toBe(true);

    await flushMemoryCache();
    expect(driver.data.has('a')).toBe(false);
    expect(driver.removals).toEqual(['a']);
  });

  it('возвращает записи в очередь, если драйвер упал (квота)', async () => {
    driver.failWrites = true;
    cacheSet('a', '1');

    await flushMemoryCache();

    expect(getCacheWriteState().pending).toBe(1);
    expect(getCacheWriteState().error).toBeTruthy();

    // Как только запись снова проходит — данные уходят в драйвер, ошибка снимается.
    driver.failWrites = false;
    await flushMemoryCache();

    expect(driver.data.get('a')).toBe('1');
    expect(getCacheWriteState().error).toBeNull();
  });

  it('сериализует параллельные сбросы: более новая запись не перетирается старой', async () => {
    // Медленный драйвер делает гонку наблюдаемой: без очереди второй flush
    // мог бы завершиться раньше первого и оставить старое значение.
    const slow = makeFakeDriver();
    const setMany = slow.setMany.bind(slow);
    slow.setMany = async entries => {
      await new Promise(resolve => setTimeout(resolve, 5));
      return setMany(entries);
    };
    attachDriver(slow);

    cacheSet('a', '1');
    const first = flushMemoryCache();
    cacheSet('a', '2');
    const second = flushMemoryCache();
    await Promise.all([first, second]);

    expect(slow.data.get('a')).toBe('2');
  });

  it('уведомляет подписчиков о постановке записи и о сбросе', async () => {
    let calls = 0;
    const unsubscribe = subscribeMemoryCache(() => {
      calls += 1;
    });

    cacheSet('a', '1');
    expect(calls).toBeGreaterThan(0);

    const beforeFlush = calls;
    await flushMemoryCache();
    expect(calls).toBeGreaterThan(beforeFlush);

    unsubscribe();
    const afterUnsubscribe = calls;
    cacheSet('b', '2');
    expect(calls).toBe(afterUnsubscribe);
  });

  it('не воскрешает записи области, удалённой во время неудачного сброса', async () => {
    let putCalls = 0;
    let scopeRemoved = 0;
    let rejectPut: ((error: unknown) => void) | null = null;
    const records: RecordStoreApi = {
      list: async () => [],
      get: async () => null,
      getMany: async () => [],
      putMany: async () => {
        putCalls += 1;
        return new Promise<void>((_resolve, reject) => {
          rejectPut = reject;
        });
      },
      removeMany: async () => {},
      removeScope: async () => {
        scopeRemoved += 1;
      },
    };
    attachDriver(driver, records);

    recordSet('chapters', chapterRecordKey('book-1', 'ch-1'), 'старый текст');
    const first = flushMemoryCache();
    // Даём flushOnce дойти до putMany, пока батч уже снят.
    for (let i = 0; i < 20 && !rejectPut; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    expect(rejectPut, 'putMany должен быть вызван').toBeTruthy();
    recordRemoveScope('chapters', 'book-1');
    // Присваивание в колбэке не видно control-flow анализу — явно сужаем тип.
    (rejectPut as ((error: unknown) => void) | null)?.(new Error('квота'));
    await first;
    await flushMemoryCache();

    // Старая запись не вернулась в очередь, удаление области выполнилось.
    expect(putCalls).toBe(1);
    expect(scopeRemoved).toBe(1);
  });
});
