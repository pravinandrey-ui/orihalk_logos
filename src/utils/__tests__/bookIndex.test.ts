import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  BOOK_INDEX_VERSION,
  backfillBookIndex,
  getBookList,
  readBookById,
  saveBookToStorage,
} from '../storage';
import { STORAGE_KEYS, bookKey } from '../storageKeys';
import type { Book } from '../../types/book';
import { stubWebStorage } from '../../test/helpers/storage';

/**
 * Индекс книг — то, что читает список «Проекты».
 *
 * Карточки берут `completedAt`/`hasSummaries` из индекса (иначе открытие списка
 * на большой библиотеке читало бы все документы), поэтому проверяем: запись книги
 * заполняет эти поля, старая запись индекса достраивается один раз, а в самом
 * индексе не остаётся текста глав.
 */

function makeBook(id: string, options: { summary?: string; completedAt?: number } = {}): Book {
  return {
    id,
    title: `Книга ${id}`,
    genre: 'Фэнтези',
    synopsis: 'Идея книги.',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [
      {
        id: `${id}-ch1`,
        number: 1,
        title: 'Глава 1: Пролог',
        plan: 'Вводная сцена.',
        content: 'Текст главы с уникальной строкой.',
        entitiesChanged: [],
        contentHistory: [],
        wordCount: 5,
        ...(options.summary ? { summary: options.summary } : {}),
      },
    ],
    createdAt: 1,
    updatedAt: 2,
    ...(options.completedAt ? { completedAt: options.completedAt } : {}),
  };
}

let local: Storage;

beforeEach(() => {
  local = stubWebStorage().local;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('индекс книг', () => {
  it('пишет в индекс completedAt, hasSummaries и версию формы записи', () => {
    const book = makeBook('b1', { summary: 'Итог главы.', completedAt: 12345 });

    const result = saveBookToStorage(book);

    expect(result.success).toBe(true);
    const [meta] = getBookList();
    expect(meta.hasSummaries).toBe(true);
    expect(meta.completedAt).toBe(12345);
    expect(meta.indexVersion).toBe(BOOK_INDEX_VERSION);
    expect(meta.chapterCount).toBe(1);
  });

  it('пишет в индекс знаки с пробелами (для счётчиков объёма)', () => {
    const book = makeBook('b1-chars');
    const expected = book.chapters.reduce((sum, ch) => sum + (ch.content || '').length, 0);

    saveBookToStorage(book);

    const [meta] = getBookList();
    expect(meta.totalChars).toBe(expected);
    expect(meta.totalChars).toBeGreaterThan(0);
  });

  it('не хранит в индексе текст глав (лёгкий список)', () => {
    saveBookToStorage(makeBook('b2'));

    const index = local.getItem(STORAGE_KEYS.booksIndex) as string;
    expect(index).toContain('Книга b2');
    expect(index).not.toContain('Текст главы с уникальной строкой');
  });

  it('флаг hasSummaries выставляется по саммари глав', () => {
    saveBookToStorage(makeBook('b3'));
    expect(getBookList()[0].hasSummaries).toBe(false);
  });

  it('у старой записи индекса саммари считается неизвестным и остаётся доступным', () => {
    local.setItem(
      STORAGE_KEYS.booksIndex,
      JSON.stringify([
        {
          id: 'legacy',
          title: 'Старая книга',
          genre: 'Проза',
          synopsis: '',
          chapterCount: 3,
          totalWords: 900,
          createdAt: 1,
          updatedAt: 1,
        },
      ])
    );

    const [meta] = getBookList();
    // Поля нет — считаем, что саммари может быть: диалог откроется и сам покажет,
    // что собирать не из чего. Точное значение появится при первой записи книги.
    expect(meta.hasSummaries).toBe(true);
    expect(meta.kind).toBe('book');
  });

  it('достраивает старые записи индекса из документов один раз', () => {
    const book = makeBook('legacy-2');
    local.setItem(bookKey(book.id), JSON.stringify(book));
    local.setItem(
      STORAGE_KEYS.booksIndex,
      JSON.stringify([
        {
          id: book.id,
          title: book.title,
          genre: book.genre,
          synopsis: '',
          chapterCount: 1,
          totalWords: 5,
          createdAt: 1,
          updatedAt: 1,
        },
      ])
    );

    expect(backfillBookIndex()).toBe(1);

    const [meta] = getBookList();
    expect(meta.indexVersion).toBe(BOOK_INDEX_VERSION);
    expect(meta.hasSummaries).toBe(false);
    // Повторный проход ничего не делает: запись уже в актуальной форме.
    expect(backfillBookIndex()).toBe(0);
  });

  it('считает слова из текста, когда wordCount не проставлен', () => {
    // Реальный баг: у главы есть текст, а слово-счётчик не заполнен (импорт,
    // старые записи) — карточка показывала «0 слов · 0,18 а.л.».
    const book = makeBook('b-zero');
    book.chapters[0].wordCount = 0;

    saveBookToStorage(book);

    const [meta] = getBookList();
    expect(meta.totalWords).toBe(5);
    expect(meta.totalChars).toBe('Текст главы с уникальной строкой.'.length);
  });

  it('backfillBookIndex пересобирает запись версии 4 с нулевым объёмом', () => {
    const book = makeBook('legacy-volume');
    book.chapters[0].wordCount = 0;
    local.setItem(bookKey(book.id), JSON.stringify(book));
    local.setItem(
      STORAGE_KEYS.booksIndex,
      JSON.stringify([
        {
          id: book.id,
          title: book.title,
          genre: book.genre,
          synopsis: '',
          chapterCount: 1,
          totalWords: 0,
          totalChars: 0,
          createdAt: 1,
          updatedAt: 1,
          indexVersion: 4,
        },
      ])
    );

    expect(backfillBookIndex()).toBe(1);

    const [meta] = getBookList();
    expect(meta.indexVersion).toBe(BOOK_INDEX_VERSION);
    expect(meta.totalWords).toBe(5);
  });

  it('читает книгу по id (асинхронный путь для закрытых книг)', async () => {
    const book = makeBook('b4');
    saveBookToStorage(book);

    const loaded = await readBookById('b4');
    expect(loaded?.id).toBe('b4');
    expect(loaded?.title).toBe('Книга b4');
    expect(await readBookById('нет-такой')).toBeNull();
  });
});
