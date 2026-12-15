import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initStorage, resetStorage } from '../../storage/index';
import { createEmulatedRecordStore } from '../../storage/recordEmulation';
import { flushMemoryCache } from '../../storage/memoryCache';
import { saveBookToStorage } from '../../storage';
import { readChapterSnapshots, resetSnapshotStore } from '../../storage/snapshotStore';
import { makeBook, makeChapter, makeVersion } from '../../../test/factories/book';
import { makeFakeDriver, type FakeDriver } from './fakeDriver';

/**
 * R9: открытие истории одной главы не должно читать снимки всех книг
 * библиотеки. Раньше `readChapterSnapshots` звал `list('snapshots')` — на
 * IndexedDB это вытягивало всю историю всех книг (мегабайты), а нужна одна
 * цепочка из 3–5 срезов.
 */

let driver: FakeDriver;

beforeEach(async () => {
  driver = makeFakeDriver();
  await initStorage({ driver, skipLifecycleHooks: true });
});

afterEach(() => {
  resetStorage();
  resetSnapshotStore();
});

function bookWithHistory(bookId: string, chapterId: string, snapshots: number, prefix: string) {
  const chapter = makeChapter({
    id: chapterId,
    number: 1,
    content: `${prefix} текущий текст.`,
    contentHistory: Array.from({ length: snapshots }, (_, index) =>
      makeVersion({
        id: `${bookId}-snap-${index}`,
        timestamp: 1000 + index,
        content: `${prefix} версия ${index}.`,
      })
    ),
    historyCount: snapshots,
  });
  return makeBook({ id: bookId, title: `Книга ${bookId}`, chapters: [chapter] });
}

describe('ленивая загрузка истории версий', () => {
  it('читает из драйвера только срезы нужной главы, без полного getAll', async () => {
    saveBookToStorage(bookWithHistory('book-a', 'ch-1', 3, 'A'));
    // Соседняя книга с тем же id главы и большим журналом — её трогать нельзя.
    saveBookToStorage(bookWithHistory('book-b', 'ch-1', 50, 'B'));
    await flushMemoryCache();

    resetStorage();
    resetSnapshotStore();
    await initStorage({ driver, skipLifecycleHooks: true });
    resetSnapshotStore();

    const getAll = vi.spyOn(driver, 'getAll');
    const get = vi.spyOn(driver, 'get');

    const chain = await readChapterSnapshots('book-a', 'ch-1');

    expect(chain).toHaveLength(3);
    expect(chain.map(snapshot => snapshot.content)).toEqual([
      'A версия 2.',
      'A версия 1.',
      'A версия 0.',
    ]);
    // Полного чтения всех записей (и тем более всех книг) при открытии истории нет.
    expect(getAll).not.toHaveBeenCalled();
    // Значения читаются только по ключам срезов этой главы.
    expect(get.mock.calls.length).toBe(3);
    for (const [key] of get.mock.calls) {
      expect(key).toContain('book-a\u001fch-1');
      expect(key).not.toContain('book-b');
    }
  });

  it('фолбэк без listScope фильтрует list по области и не ломает чтение', async () => {
    resetStorage();
    const base = makeFakeDriver();
    const emulated = createEmulatedRecordStore(base);
    const { listScope: _omitted, ...records } = emulated;
    // Драйвер с API записей без необязательного listScope: путь старого контракта.
    const fallbackDriver = { ...base, records };
    await initStorage({ driver: fallbackDriver, skipLifecycleHooks: true });
    saveBookToStorage(bookWithHistory('book-d', 'ch-1', 2, 'D'));
    saveBookToStorage(bookWithHistory('book-e', 'ch-1', 4, 'E'));
    await flushMemoryCache();
    resetStorage();
    resetSnapshotStore();
    await initStorage({ driver: fallbackDriver, skipLifecycleHooks: true });
    resetSnapshotStore();

    const chain = await readChapterSnapshots('book-d', 'ch-1');
    expect(chain).toHaveLength(2);
    expect(chain.every(snapshot => snapshot.content?.startsWith('D '))).toBe(true);
  });

  it('повторное открытие истории той же главы не обращается к драйверу', async () => {
    saveBookToStorage(bookWithHistory('book-c', 'ch-1', 2, 'C'));
    await flushMemoryCache();
    resetStorage();
    resetSnapshotStore();
    await initStorage({ driver, skipLifecycleHooks: true });
    resetSnapshotStore();

    const first = await readChapterSnapshots('book-c', 'ch-1');
    expect(first).toHaveLength(2);

    const getAll = vi.spyOn(driver, 'getAll');
    const get = vi.spyOn(driver, 'get');
    const second = await readChapterSnapshots('book-c', 'ch-1');
    expect(second).toHaveLength(2);
    expect(getAll).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });
});
