import { describe, it, expect, afterEach } from 'vitest';
import {
  attachDriver,
  detachDriver,
  recordDigest,
  recordScopeEntries,
  recordSet,
} from '../../storage/memoryCache';
import { createMemoryDriver } from '../../storage/index';
import { createEmulatedRecordStore } from '../../storage/recordEmulation';
import { chapterRecordKey } from '../../storage/recordKeys';

/**
 * Сканирование in-memory записей: `recordScopeEntries` не должен материализовать
 * весь store ради одной книги, а `recordDigest` должен быть устойчив к порядку
 * обхода — на нём держится отметка суточной копии между сессиями.
 */

afterEach(() => {
  detachDriver();
});

function attach(): void {
  const driver = createMemoryDriver();
  attachDriver(driver, createEmulatedRecordStore(driver));
}

function fill(bookId: string, chapters: number): void {
  for (let index = 0; index < chapters; index += 1) {
    recordSet('chapters', chapterRecordKey(bookId, `ch-${index}`), `{"content":"${index}"}`);
  }
}

describe('сканирование записей', () => {
  it('область возвращает только записи своей книги', () => {
    attach();
    fill('first', 3);
    fill('second', 5);

    const entries = recordScopeEntries('chapters', 'first');
    expect(entries).toHaveLength(3);
    expect(entries.every(entry => entry.key.startsWith('first\u001f'))).toBe(true);
  });

  it('отпечаток не зависит от порядка обхода записей', () => {
    attach();
    fill('first', 2);
    fill('second', 3);
    const first = recordDigest('chapters');

    detachDriver();
    attach();
    fill('second', 3);
    fill('first', 2);

    expect(recordDigest('chapters')).toBe(first);

    recordSet('chapters', chapterRecordKey('second', 'ch-3'), '{"content":"new"}');
    expect(recordDigest('chapters')).not.toBe(first);
  });
});
