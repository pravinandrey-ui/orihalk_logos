import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { initStorage, resetStorage } from '../storage/index';
import { flushMemoryCache } from '../storage/memoryCache';
import { saveBookToStorage } from '../storage';
import { exportWorkspaceJson } from '../workspaceTransfer';
import { pushSnapshot } from '../chapterHistory';
import { makeBook, makeChapter } from '../../test/factories/book';
import { makeFakeDriver, type FakeDriver } from './storage/fakeDriver';
import { stubWebStorage } from '../../test/helpers/storage';
import type { VersionSnapshot } from '../../types/book';

/**
 * Суточная копия — лёгкий конверт: без полных историй версий и без отступов.
 * Ручной бэкап сохраняет прежний вид (все версии, pretty-print).
 */

const TEXT = 'Текст главы с несколькими версиями в журнале.';

let driver: FakeDriver;

beforeEach(async () => {
  stubWebStorage();
  driver = makeFakeDriver();
  await initStorage({ driver });
});

afterEach(() => {
  resetStorage();
  vi.unstubAllGlobals();
});

describe('суточная копия пространства', () => {
  it('компактная копия не тянет полные истории, ручной бэкап — тянет', async () => {
    // Готовим книгу с тремя снимками, затем «перезагружаем» хранилище: история
    // главы сводится к хвосту, остальные срезы читаются лениво.
    let history: VersionSnapshot[] = [];
    ['Старая версия один.', 'Старая версия два.', 'Старая версия три.'].forEach((text, index) => {
      history = pushSnapshot({
        history,
        content: text,
        wordCount: 3,
        id: `snap-${index}`,
        timestamp: 1000 + index,
      });
    });
    saveBookToStorage(
      makeBook({
        id: 'book-history',
        chapters: [
          makeChapter({
            id: 'ch-history',
            content: TEXT,
            contentHistory: history,
            historyCount: history.length,
          }),
        ],
      })
    );
    await flushMemoryCache();
    const data = new Map(driver.data);
    resetStorage();
    driver = makeFakeDriver();
    driver.data = data;
    await initStorage({ driver });

    const daily = await exportWorkspaceJson({ histories: false, compact: true });
    const manual = await exportWorkspaceJson();

    expect(daily).not.toContain('\n');
    expect(manual).toContain('\n  "format"');
    type Envelope = { books: Array<{ chapters: Array<{ contentHistory: unknown[] }> }> };
    const dailyBook = (JSON.parse(daily) as Envelope).books[0];
    const manualBook = (JSON.parse(manual) as Envelope).books[0];
    expect(dailyBook.chapters[0].contentHistory).toHaveLength(1);
    expect(manualBook.chapters[0].contentHistory).toHaveLength(3);
    expect(daily.length).toBeLessThan(manual.length);
  });
});
