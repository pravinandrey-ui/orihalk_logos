import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeBook } from '../../test/factories';
import { saveBookToStorage } from '../../utils/storage';

beforeEach(() => {
  vi.resetModules();
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function setup() {
  const { useBookStore } = await import('../useBookStore');
  const book = makeBook({
    id: 'book-1',
    title: 'Импортированная рукопись',
    genre: 'Городское фэнтези',
    synopsis: '',
    chapters: [
      {
        id: 'c1',
        number: 1,
        title: 'Глава 1',
        plan: '',
        content: 'Текст первой главы.',
        entitiesChanged: [],
        contentHistory: [],
        wordCount: 3,
      },
      {
        id: 'c2',
        number: 2,
        title: 'Глава 2',
        plan: '',
        content: 'Текст второй главы.',
        entitiesChanged: [],
        contentHistory: [],
        wordCount: 3,
      },
    ],
    generationConfig: { steps: [], targetChapterCount: 2, pauseBetweenChapters: true },
    createdAt: 0,
    updatedAt: 0,
  });
  useBookStore.setState({ currentBook: book, activeChapterId: 'c2' });
  return useBookStore;
}

describe('startBookContinuation', () => {
  it('добавляет главы в конец, не трогая написанное, и открывает первую новую', async () => {
    const store = await setup();
    const firstNewId = store.getState().startBookContinuation({
      chapterCount: 3,
      direction: '  Вернуть линию маяка.  ',
    });

    const book = store.getState().currentBook!;
    expect(book.chapters).toHaveLength(5);
    expect(firstNewId).toBe(book.chapters[2].id);
    expect(store.getState().activeChapterId).toBe(firstNewId);
    expect(book.chapters[2].content).toBe('');
    expect(book.chapters[2].number).toBe(3);
    expect(book.chapters[0].content).toBe('Текст первой главы.');
    expect(book.continuationDirection).toBe('Вернуть линию маяка.');
    expect(book.generationConfig?.targetChapterCount).toBe(5);
  });

  it('больше десяти глав за заход не добавляет', async () => {
    const store = await setup();
    store.getState().startBookContinuation({ chapterCount: 50 });
    expect(store.getState().currentBook!.chapters).toHaveLength(12);
  });

  it('без книги или глав ничего не делает', async () => {
    const store = await setup();
    store.setState({ currentBook: null });
    expect(store.getState().startBookContinuation({ chapterCount: 2 })).toBeNull();

    const empty = makeBook({ id: 'empty', title: 'Пустая', genre: 'Проза', chapters: [] });
    store.setState({ currentBook: empty });
    expect(store.getState().startBookContinuation({ chapterCount: 2 })).toBeNull();
  });

  it('пустое направление в повторном запуске снимает прежнее', async () => {
    const store = await setup();
    store.getState().startBookContinuation({ chapterCount: 1, direction: 'Первый курс' });
    store.getState().startBookContinuation({ chapterCount: 1, direction: '   ' });
    expect(store.getState().currentBook!.continuationDirection).toBeUndefined();
  });

  it('дописывает книгу по id, не уводя открытую книгу', async () => {
    const store = await setup();
    const other = makeBook({
      id: 'book-2',
      title: 'Другая',
      genre: 'Проза',
      chapters: [
        {
          id: 'o1',
          number: 1,
          title: 'Глава 1',
          plan: '',
          content: 'Текст.',
          entitiesChanged: [],
          contentHistory: [],
          wordCount: 1,
        },
      ],
    });
    saveBookToStorage(other);

    const firstNewId = store.getState().startBookContinuation({
      bookId: 'book-2',
      chapterCount: 1,
    });

    expect(firstNewId).toBeTruthy();
    expect(store.getState().currentBook!.id).toBe('book-1');
    expect(store.getState().currentBook!.chapters).toHaveLength(2);
    expect(store.getState().bookList.find(b => b.id === 'book-2')?.chapterCount).toBe(2);
  });

  it('направление можно убрать, главы остаются', async () => {
    const store = await setup();
    store.getState().startBookContinuation({ chapterCount: 2, direction: 'Курс' });
    store.getState().clearContinuationDirection();

    const book = store.getState().currentBook!;
    expect(book.continuationDirection).toBeUndefined();
    expect(book.chapters).toHaveLength(4);
  });
});
