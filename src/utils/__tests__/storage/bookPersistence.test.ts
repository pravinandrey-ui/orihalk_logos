import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { initStorage, resetStorage } from '../../storage/index';
import { flushMemoryCache } from '../../storage/memoryCache';
import {
  chapterRecordKey,
  emulatedRecordKvKey,
  snapshotRecordKey,
} from '../../storage/recordKeys';
import { bookKey } from '../../storageKeys';
import { deleteBookFromStorage, getBookById, getBookList, saveBookToStorage } from '../../storage';
import { makeBook, makeChapter, makeVersion } from '../../../test/factories/book';
import { makeFakeDriver, type FakeDriver } from './fakeDriver';

/**
 * Запись нормализованной книги: главное обещание — правка одной главы пишет
 * одну запись, а не весь документ книги.
 *
 * Проверяем это по журналу драйвера (`FakeDriver.writes`): после правки текста в
 * последнем батче должна быть ровно одна запись главы — и ни шапки, ни Библии.
 */

let driver: FakeDriver;

beforeEach(async () => {
  driver = makeFakeDriver();
  await initStorage({ driver });
});

afterEach(() => {
  resetStorage();
});

function bookWithText(content: string) {
  return makeBook({
    id: 'book-1',
    title: 'Стеклянный берег',
    chapters: [makeChapter({ id: 'ch-1', content })],
  });
}

async function storedRecord(store: string, key: string): Promise<unknown> {
  const raw = await driver.get(emulatedRecordKvKey(store, key));
  return raw === null ? null : JSON.parse(raw);
}

describe('запись книги записями', () => {
  it('раскладывает новую книгу на шапку, главу и Библию', async () => {
    const result = saveBookToStorage(bookWithText('Первый текст.'));
    await flushMemoryCache();

    expect(result.success).toBe(true);
    // Записей нет — книга пишется только документами.
    expect(await driver.get(bookKey('book-1'))).toBeNull();

    const shell = (await storedRecord('books', 'book-1')) as { title: string };
    expect(shell.title).toBe('Стеклянный берег');
    const chapter = (await storedRecord('chapters', chapterRecordKey('book-1', 'ch-1'))) as {
      content: string;
    };
    expect(chapter.content).toBe('Первый текст.');
    expect(await storedRecord('entities', 'book-1')).not.toBeNull();
  });

  it('правка текста пишет только запись главы', async () => {
    const book = bookWithText('Первый текст.');
    saveBookToStorage(book);
    await flushMemoryCache();
    driver.writes.length = 0;

    const edited = {
      ...book,
      chapters: [{ ...book.chapters[0], content: 'Второй текст.' }],
      updatedAt: book.updatedAt + 1000,
    };
    saveBookToStorage(edited);
    await flushMemoryCache();

    const lastBatch = driver.writes[driver.writes.length - 1];
    expect(lastBatch).toHaveLength(1);
    expect(lastBatch[0].key).toBe(emulatedRecordKvKey('chapters', chapterRecordKey('book-1', 'ch-1')));
    expect(lastBatch[0].value).toContain('Второй текст.');

    // Шапка книги осталась прежней: `updatedAt` в сравнении не участвует, иначе
    // каждый символ текста переписывал бы документ целиком.
    const shell = (await storedRecord('books', 'book-1')) as { chapters: Array<{ id: string }> };
    expect(shell.chapters).toHaveLength(1);
  });

  it('собирает книгу обратно из записей', async () => {
    const book = bookWithText('Текст главы.');
    saveBookToStorage(book);
    await flushMemoryCache();

    const loaded = getBookById('book-1');
    expect(loaded?.title).toBe('Стеклянный берег');
    expect(loaded?.chapters[0].content).toBe('Текст главы.');
    expect(loaded?.chapters[0].wordCount).toBe(2);
    expect(getBookList()[0].title).toBe('Стеклянный берег');
  });

  it('удаляет книгу вместе со всеми её записями', async () => {
    saveBookToStorage(bookWithText('Текст главы.'));
    await flushMemoryCache();

    deleteBookFromStorage('book-1');
    await flushMemoryCache();

    expect(getBookById('book-1')).toBeNull();
    expect(getBookList()).toHaveLength(0);
    expect(await driver.get(emulatedRecordKvKey('books', 'book-1'))).toBeNull();
    expect(await driver.get(emulatedRecordKvKey('chapters', chapterRecordKey('book-1', 'ch-1')))).toBeNull();
    expect(await driver.get(emulatedRecordKvKey('entities', 'book-1'))).toBeNull();
  });

  it('не удаляет старый монолит, пока записи не записались', async () => {
    // Старое сохранение: монолит уже лежит в хранилище, записей ещё нет.
    resetStorage();
    driver = makeFakeDriver();
    driver.data.set(bookKey('book-1'), JSON.stringify({ legacy: true }));
    await initStorage({ driver });

    // Квота на записи: монолит обязан остаться единственной копией книги.
    driver.failWrites = true;
    saveBookToStorage(bookWithText('Текст.'));
    await flushMemoryCache();

    expect(await driver.get(bookKey('book-1'))).not.toBeNull();
    expect(
      await driver.get(emulatedRecordKvKey('chapters', chapterRecordKey('book-1', 'ch-1')))
    ).toBeNull();

    // Запись прошла — теперь монолит можно удалить.
    driver.failWrites = false;
    await flushMemoryCache();

    expect(await driver.get(bookKey('book-1'))).toBeNull();
    expect(
      await driver.get(emulatedRecordKvKey('chapters', chapterRecordKey('book-1', 'ch-1')))
    ).not.toBeNull();
  });

  it('удаление книги и импорт с тем же id не теряют новые записи', async () => {
    saveBookToStorage(bookWithText('Старый текст.'));
    await flushMemoryCache();

    // Окно дебаунса: книгу удалили и сразу импортировали с тем же id.
    deleteBookFromStorage('book-1');
    saveBookToStorage(bookWithText('Новый текст.'));
    await flushMemoryCache();

    // На диске должна остаться новая глава, а не результат удаления области.
    const chapter = (await storedRecord(
      'chapters',
      chapterRecordKey('book-1', 'ch-1')
    )) as { content: string };
    expect(chapter.content).toBe('Новый текст.');
    expect(getBookById('book-1')?.chapters[0].content).toBe('Новый текст.');
  });

  it('держит журнал версий отдельными записями, а в книге — только «хвост»', async () => {
    const book = bookWithText('Текущий текст.');
    const withSnapshot = {
      ...book,
      chapters: [
        {
          ...book.chapters[0],
          contentHistory: [makeVersion({ id: 'snap-1', content: 'Старый текст.' })],
        },
      ],
    };
    saveBookToStorage(withSnapshot);
    await flushMemoryCache();

    const stored = (await storedRecord(
      'snapshots',
      snapshotRecordKey('book-1', 'ch-1', 'snap-1')
    )) as { snapshot: { id: string }; order: number };
    expect(stored.snapshot.id).toBe('snap-1');
    expect(stored.order).toBe(0);

    // В собранной книге цепочка — только хвост; полное число срезов знает счётчик.
    const loaded = getBookById('book-1');
    expect(loaded?.chapters[0].historyCount).toBe(1);
    expect(loaded?.chapters[0].contentHistory).toHaveLength(1);
  });
});
