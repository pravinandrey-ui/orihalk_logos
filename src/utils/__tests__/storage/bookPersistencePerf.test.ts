import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { initStorage, resetStorage } from '../../storage/index';
import { flushMemoryCache } from '../../storage/memoryCache';
import { chapterRecordKey, emulatedRecordKvKey } from '../../storage/recordKeys';
import { STORAGE_KEYS } from '../../storageKeys';
import { saveBookToStorage } from '../../storage';
import type { Book } from '../../../types/book';
import { makeBook, makeChapter } from '../../../test/factories/book';
import { makeFakeDriver, type FakeDriver } from './fakeDriver';

/**
 * Регрессия производительности записи: правка одной главы не должна
 * сериализовать всю книгу и переписывать её индекс.
 *
 * Считаем вызовы `JSON.stringify` на серии из десяти сохранений книги с тремя
 * и с шестьюдесятью главами: число вызовов обязано быть одинаковым — иначе
 * стоимость правки растёт вместе с размером книги.
 */

let driver: FakeDriver;

beforeEach(async () => {
  driver = makeFakeDriver();
  await initStorage({ driver });
});

afterEach(() => {
  resetStorage();
});

function bookWithChapters(id: string, count: number): Book {
  return makeBook({
    id,
    chapters: Array.from({ length: count }, (_, index) =>
      makeChapter({
        id: `${id}-ch-${index}`,
        number: index + 1,
        content: `Текст главы ${index}.`,
      })
    ),
  });
}

async function storedRecord(bookId: string, chapterId: string): Promise<string> {
  return (
    (await driver.get(emulatedRecordKvKey('chapters', chapterRecordKey(bookId, chapterId)))) ?? ''
  );
}

async function countStringifies(chapters: number): Promise<number> {
  const book = bookWithChapters('perf-book', chapters);
  saveBookToStorage(book);
  await flushMemoryCache();

  const spy = vi.spyOn(JSON, 'stringify');
  for (let index = 0; index < 10; index += 1) {
    const next = {
      ...book,
      updatedAt: book.updatedAt + index + 1,
      chapters: book.chapters.map((chapter, position) =>
        position === 0 ? { ...chapter, content: `Новый текст ${index}.` } : chapter
      ),
    };
    saveBookToStorage(next);
    await flushMemoryCache();
  }
  const calls = spy.mock.calls.length;
  spy.mockRestore();
  return calls;
}

describe('запись одной главы', () => {
  it('десять сохранений дают одно и то же число JSON.stringify для 3 и 60 глав', async () => {
    const small = await countStringifies(3);
    const large = await countStringifies(60);

    expect(small).toBeGreaterThan(0);
    expect(large).toBe(small);
  });

  it('не пишет шапку, Библию, соседние главы и индекс без изменений', async () => {
    const book = bookWithChapters('one-chapter', 5);
    saveBookToStorage(book);
    await flushMemoryCache();
    driver.writes.length = 0;

    // Та же длина и то же число слов: запись индекса тоже не должна меняться.
    const edited = {
      ...book,
      chapters: book.chapters.map((chapter, index) =>
        index === 2 ? { ...chapter, content: 'Текст главы X.' } : chapter
      ),
    };
    saveBookToStorage(edited);
    await flushMemoryCache();

    const keys = driver.writes.flat().map(entry => entry.key);
    expect(keys).toEqual([
      emulatedRecordKvKey('chapters', chapterRecordKey('one-chapter', 'one-chapter-ch-2')),
    ]);
    expect(keys).not.toContain(STORAGE_KEYS.booksIndex);
    expect(keys).not.toContain(emulatedRecordKvKey('books', 'one-chapter'));
    expect(keys).not.toContain(emulatedRecordKvKey('entities', 'one-chapter'));
  });

  it('ловит правку полей на месте и не переносит кэш на другую книгу', async () => {
    const first = bookWithChapters('first', 2);
    const second = bookWithChapters('second', 2);
    saveBookToStorage(first);
    saveBookToStorage(second);
    await flushMemoryCache();

    // Объект главы тот же, но текст изменён: версия записи обязана это видеть.
    first.chapters[0].content = 'Правка на месте.';
    saveBookToStorage(first);
    await flushMemoryCache();

    expect(await storedRecord('first', 'first-ch-0')).toContain('Правка на месте.');
    expect(await storedRecord('second', 'second-ch-0')).toContain('Текст главы 0.');

    const changedSecond = {
      ...second,
      chapters: second.chapters.map((chapter, index) =>
        index === 1 ? { ...chapter, content: 'Вторая книга, новая глава.' } : chapter
      ),
    };
    saveBookToStorage(changedSecond);
    await flushMemoryCache();

    expect(await storedRecord('second', 'second-ch-1')).toContain('Вторая книга, новая глава.');
    expect(await storedRecord('first', 'first-ch-1')).toContain('Текст главы 1.');
  });
});
