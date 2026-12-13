import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { initStorage, resetStorage } from '../../storage/index';
import { flushMemoryCache } from '../../storage/memoryCache';
import {
  chapterRecordKey,
  emulatedRecordKvKey,
  snapshotRecordKey,
} from '../../storage/recordKeys';
import { bookKey } from '../../storageKeys';
import {
  deleteBookFromStorage,
  getBookById,
  getBookList,
  saveBookToStorage,
  withBookHistories,
} from '../../storage';
import { getBookAssembleIssues } from '../../storage/bookAssembler';
import { readChapterSnapshots } from '../../storage/snapshotStore';
import { materializeSnapshot, pushSnapshot } from '../../chapterHistory';
import { buildBookCopy } from '../../bookCopy';
import { applyContentUpdate } from '../../../stores/chapterContentUpdate';
import type { VersionSnapshot } from '../../../types/book';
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

/**
 * Длинные почти одинаковые тексты: правка между ними — маленький патч, иначе
 * `pushSnapshot` сам решил бы хранить полный срез и тест перестал бы ловить
 * ошибку «патч от хвоста».
 */
const LONG_BASE =
  'Ирис медленно шла по длинному коридору замка, считая шаги и слушая, как эхо отвечает на каждый из них. ';
/** Тексты трёх срезов по порядку: 0 — самый старый. */
const THREE_VERSIONS = [
  `${LONG_BASE}Это была версия один.`,
  `${LONG_BASE}Это была версия два.`,
  `${LONG_BASE}Это была версия три.`,
];
const CURRENT_TEXT = `${LONG_BASE}Это был текущий текст.`;
const EDITED_TEXT = `${LONG_BASE}Это был новый текст.`;

/**
 * Книга с цепочкой из трёх срезов, сохранённая и перечитанная: после
 * перезагрузки в памяти у главы остаётся только «хвост» журнала.
 */
async function reloadBookWithThreeSnapshots() {
  let history: VersionSnapshot[] = [];
  THREE_VERSIONS.forEach((text, index) => {
    history = pushSnapshot({
      history,
      content: text,
      wordCount: text.split(/\s+/).length,
      id: `snap-${index}`,
      timestamp: 1000 + index,
    });
  });

  saveBookToStorage(
    makeBook({
      id: 'book-1',
      chapters: [
        makeChapter({
          id: 'ch-1',
          content: CURRENT_TEXT,
          contentHistory: history,
          historyCount: history.length,
        }),
      ],
    })
  );
  await flushMemoryCache();

  resetStorage();
  await initStorage({ driver });

  const loaded = getBookById('book-1');
  expect(loaded).not.toBeNull();
  return loaded!;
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

  it('сбой записи записей не удаляет монолит: он остаётся последним рубежом', async () => {
    // Старое сохранение: монолит уже в хранилище, записей ещё нет.
    resetStorage();
    driver = makeFakeDriver();
    driver.data.set(bookKey('book-1'), JSON.stringify({ legacy: true }));
    await initStorage({ driver });

    // Падает только запись записей книги: удаление монолита прошло бы, если бы
    // его ставили в общую очередь немедленно.
    driver.failRecordWrites = true;
    saveBookToStorage(bookWithText('Текст.'));
    await flushMemoryCache();

    expect(await driver.get(bookKey('book-1'))).not.toBeNull();
    expect(
      await driver.get(emulatedRecordKvKey('chapters', chapterRecordKey('book-1', 'ch-1')))
    ).toBeNull();

    // Запись прошла — отложенное удаление монолита выполняется.
    driver.failRecordWrites = false;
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

  it('битую запись главы не отдаёт пустой главой и не перезаписывает', async () => {
    saveBookToStorage(bookWithText('Живой текст.'));
    await flushMemoryCache();

    // Портим запись на диске и перечитываем хранилище, как после перезагрузки.
    const key = emulatedRecordKvKey('chapters', chapterRecordKey('book-1', 'ch-1'));
    driver.data.set(key, '{не json');
    resetStorage();
    await initStorage({ driver });

    // Книга не «нормальная»: пустую главу вместо битой записи не показываем.
    expect(getBookById('book-1')).toBeNull();
    const issues = getBookAssembleIssues('book-1');
    expect(issues).toHaveLength(1);
    expect(issues[0].store).toBe('chapters');
    expect(issues[0].raw).toBe('{не json');

    // Сохранение поверх повреждённой записи запрещено.
    const result = saveBookToStorage(bookWithText('Новый текст.'));
    expect(result.success).toBe(false);
    await flushMemoryCache();

    expect(driver.data.get(key)).toBe('{не json');
  });

  it('битую запись Библии не подменяет пустой и не перезаписывает', async () => {
    saveBookToStorage(bookWithText('Текст главы.'));
    await flushMemoryCache();

    const key = emulatedRecordKvKey('entities', 'book-1');
    driver.data.set(key, '{не json');
    resetStorage();
    await initStorage({ driver });

    expect(getBookById('book-1')).toBeNull();
    expect(getBookAssembleIssues('book-1')[0].store).toBe('entities');

    expect(saveBookToStorage(bookWithText('Текст главы.')).success).toBe(false);
    await flushMemoryCache();

    expect(driver.data.get(key)).toBe('{не json');
  });

  it('не воскрешает устаревший монолит, если шапки нет, а главы уже в записях', async () => {
    saveBookToStorage(bookWithText('Свежий текст.'));
    await flushMemoryCache();

    // Шапка не записалась/потерялась, а старый монолит остался в хранилище:
    // читать его нельзя — он перезаписал бы свежую правку главы.
    driver.data.set(bookKey('book-1'), JSON.stringify(bookWithText('Устаревший текст.')));
    driver.data.delete(emulatedRecordKvKey('books', 'book-1'));
    resetStorage();
    await initStorage({ driver });

    expect(getBookById('book-1')).toBeNull();
  });

  it('не воскрешает монолит при битой шапке и запрещает сохранение поверх неё', async () => {
    saveBookToStorage(bookWithText('Свежий текст.'));
    await flushMemoryCache();

    driver.data.set(bookKey('book-1'), JSON.stringify(bookWithText('Устаревший текст.')));
    driver.data.set(emulatedRecordKvKey('books', 'book-1'), '{не json');
    resetStorage();
    await initStorage({ driver });

    expect(getBookById('book-1')).toBeNull();
    expect(getBookAssembleIssues('book-1')[0].store).toBe('books');
    expect(saveBookToStorage(bookWithText('Новый текст.')).success).toBe(false);
  });

  it('читает старый монолит, когда у книги нет ни одной записи', async () => {
    resetStorage();
    driver = makeFakeDriver();
    driver.data.set(bookKey('book-1'), JSON.stringify(bookWithText('Старый текст.')));
    await initStorage({ driver });

    expect(getBookById('book-1')?.chapters[0].content).toBe('Старый текст.');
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

  it('правка после перезагрузки не портит цепочку из «хвоста»', async () => {
    const loaded = await reloadBookWithThreeSnapshots();
    const chapter = loaded.chapters[0];
    expect(chapter.historyCount).toBe(3);
    expect(chapter.contentHistory).toHaveLength(1);

    const edited = applyContentUpdate(chapter, {
      content: EDITED_TEXT,
      stamp: 5000,
      saveSnapshot: true,
    });
    // Срез снят с текущего текста и обязан быть полным: голова журнала в памяти
    // неизвестна, патч от «хвоста» испортил бы цепочку.
    expect(edited.contentHistory).toHaveLength(2);
    expect(edited.contentHistory[0].content).toBe(CURRENT_TEXT);
    expect(edited.contentHistory[0].patch).toBeUndefined();

    saveBookToStorage({ ...loaded, chapters: [edited] });
    await flushMemoryCache();

    const chain = await readChapterSnapshots('book-1', 'ch-1');
    const texts = chain.map(snapshot => materializeSnapshot(chain, snapshot.id));
    expect(texts).toEqual([CURRENT_TEXT, ...THREE_VERSIONS.slice().reverse()]);
  });

  it('копия поднимает полные истории, а не только «хвост»', async () => {
    const loaded = await reloadBookWithThreeSnapshots();
    expect(loaded.chapters[0].contentHistory).toHaveLength(1);

    const [complete] = await withBookHistories([loaded]);
    expect(complete.chapters[0].contentHistory).toHaveLength(3);

    const copy = buildBookCopy(complete);
    expect(copy.chapters[0].contentHistory).toHaveLength(3);
    expect(copy.chapters[0].historyCount).toBe(3);
  });
});
