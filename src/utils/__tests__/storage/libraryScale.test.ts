import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { getBookById, getBookList, saveBookToStorage } from '../../storage';
import { initStorage, resetStorage } from '../../storage/index';
import { makeFakeDriver } from './fakeDriver';
import { exportWorkspaceJson } from '../../workspaceTransfer';
import { makeBook, makeChapter } from '../../../test/factories';
import { stubWebStorage } from '../../../test/helpers/storage';

beforeEach(async () => {
  stubWebStorage();
  await initStorage({ driver: makeFakeDriver() });
});

afterEach(() => {
  resetStorage();
});

/**
 * Q9: масштаб библиотеки. Список книг читается из индекса (без глав), книга —
 * лениво по id, а бэкап честно считает 50 × 100 глав в манифесте.
 */
describe('масштаб библиотеки', () => {
  it('50 книг × 100 глав: индекс, ленивое чтение и манифест', async () => {
    for (let bookIndex = 0; bookIndex < 50; bookIndex += 1) {
      saveBookToStorage(
        makeBook({
          id: `scale-${bookIndex}`,
          title: `Книга ${bookIndex}`,
          chapters: Array.from({ length: 100 }, (_, chapterIndex) =>
            makeChapter({
              id: `scale-${bookIndex}-ch-${chapterIndex}`,
              number: chapterIndex + 1,
              title: `Глава ${chapterIndex + 1}`,
              plan: 'План.',
              content: `Текст главы ${chapterIndex + 1}.`,
            })
          ),
        })
      );
    }

    expect(getBookList()).toHaveLength(50);
    expect(getBookById('scale-25')?.chapters).toHaveLength(100);

    const backup = JSON.parse(
      await exportWorkspaceJson({ histories: false })
    ) as { manifest: { books: number; chapters: number; omitted: string[] } };
    expect(backup.manifest.books).toBe(50);
    expect(backup.manifest.chapters).toBe(5000);
    expect(backup.manifest.omitted).toEqual(['истории версий']);
  }, 60_000);
});
