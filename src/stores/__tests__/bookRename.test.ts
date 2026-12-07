import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeBook, TEST_NOW } from '../../test/factories';
import type { Book, BookStyleConfig } from '../../types/book';
import type { StyleOperators } from '../../data/schemas';

/**
 * Переименование книги.
 *
 * Название — данные, а не подпись: оно уезжает в индекс книг, в `meta.json`, в
 * имя файла в папке автора и в промпты. Поэтому у него ровно один писатель
 * (`renameBook`), а `id` переименование не трогает — иначе переехали бы папка
 * OPFS, RAG-снимок и журнал версий главы.
 *
 * Запись **адресованная**: вход в правку живёт в карточке списка «Книги», а
 * карточка описывает любую книгу, не только открытую. Поэтому здесь проверяется
 * и закрытая книга (не `currentBook`), и открытая.
 *
 * Манера книги держится на имени записи Библиотеки, поэтому переименование
 * записи и `selectedAuthors[].authorName` — одна правка, а не две.
 */

const { showInfo } = vi.hoisted(() => ({ showInfo: vi.fn() }));

vi.mock('../../utils/toast', () => ({
  showInfo,
  showSuccess: vi.fn(),
  showError: vi.fn(),
  showActionToast: vi.fn(),
}));

beforeEach(() => {
  vi.resetModules();
  stubWebStorage();
  showInfo.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function setup(overrides: Partial<Book> = {}) {
  const { useBookStore } = await import('../useBookStore');
  const book = makeBook({ id: 'book-rename', title: 'Старое название', ...overrides });
  useBookStore.setState({ currentBook: book, activeChapterId: book.chapters[0].id });
  return { useBookStore, book };
}

/** Книга, которой нет в `currentBook`: лежит только в хранилище. */
async function storeClosed(overrides: Partial<Book> = {}) {
  const { saveBookToStorage, getBookById } = await import('../../utils/storage');
  const closed = makeBook({ id: 'book-closed', title: 'Закрытая книга', ...overrides });
  saveBookToStorage(closed);
  return { closed, getBookById };
}

const PRESET = 'Манера: Старое название';

const STYLE: StyleOperators = {
  syntax: 'Короткие рубленые фразы',
  lexicon: 'Сухая предметная лексика',
  metaphor: 'Редкая, приземлённая',
  tempo: 'средний',
  pov: 'Третье лицо',
  tonality: 'Холодная ирония',
  antiPatterns: ['пафос'],
};

function styleConfig(): BookStyleConfig {
  return {
    selectedGenres: ['Мистика'],
    selectedAuthors: [{ authorName: PRESET, weight: 100 }],
  };
}

describe('renameBook', () => {
  it('пишет обрезанное название со схлопнутыми пробелами', async () => {
    const { useBookStore } = await setup();

    expect(useBookStore.getState().renameBook('book-rename', '  Новое   имя  ')).toBe(true);

    expect(useBookStore.getState().currentBook?.title).toBe('Новое имя');
  });

  it('переименовывает закрытую книгу и не трогает открытую', async () => {
    const { getBookById } = await storeClosed();
    const { useBookStore } = await setup();

    expect(useBookStore.getState().renameBook('book-closed', 'Новая закрытая')).toBe(true);

    // Документ по id обновился…
    expect(getBookById('book-closed')?.title).toBe('Новая закрытая');
    // …индекс книг тоже…
    expect(
      useBookStore.getState().bookList.find(item => item.id === 'book-closed')?.title
    ).toBe('Новая закрытая');
    // …а открытая книга осталась при своём названии: адрес записи — id.
    expect(useBookStore.getState().currentBook?.title).toBe('Старое название');
  });

  it('пустое название не пишется: поле правки остаётся в ошибке', async () => {
    const { useBookStore } = await setup();

    expect(useBookStore.getState().renameBook('book-rename', '    ')).toBe(false);

    expect(useBookStore.getState().currentBook?.title).toBe('Старое название');
  });

  it('то же название — выход из правки без записи', async () => {
    const { useBookStore } = await setup({ updatedAt: 1000 });

    expect(useBookStore.getState().renameBook('book-rename', 'Старое название')).toBe(true);

    // Времени записи не прибавилось — значит, записи и не было.
    expect(useBookStore.getState().currentBook?.updatedAt).toBe(1000);
  });

  it('растущий `updatedAt` отмечает настоящую запись', async () => {
    const { useBookStore } = await setup({ updatedAt: 1000 });

    useBookStore.getState().renameBook('book-rename', 'Новое название');

    expect(useBookStore.getState().currentBook?.updatedAt).toBeGreaterThan(1000);
  });

  it('id книги и главы не меняются: папка OPFS и журнал версий остаются на месте', async () => {
    const { useBookStore, book } = await setup();
    const chapterId = book.chapters[0].id;

    useBookStore.getState().renameBook('book-rename', 'Новое название');

    expect(useBookStore.getState().currentBook?.id).toBe('book-rename');
    expect(useBookStore.getState().currentBook?.chapters[0].id).toBe(chapterId);
  });

  it('черновик мастера не переименовывается: название пишет мастер', async () => {
    const { useBookStore } = await setup({
      wizardDraft: { step: 1, savedAt: TEST_NOW } as unknown as Book['wizardDraft'],
    });

    expect(useBookStore.getState().renameBook('book-rename', 'Новое')).toBe(false);

    expect(useBookStore.getState().currentBook?.title).toBe('Старое название');
  });

  it('несуществующий id — отказ, а не молчаливая запись', async () => {
    const { useBookStore } = await setup();

    expect(useBookStore.getState().renameBook('нет-такой-книги', 'Новое')).toBe(false);
  });
});

describe('renameBook и запись Библиотеки', () => {
  it('переименовывает манеру книги вместе с записью Библиотеки', async () => {
    const { useLibraryStore } = await import('../useLibraryStore');
    useLibraryStore.getState().addPreset({ name: PRESET, style: STYLE });
    const { useBookStore } = await setup({ styleConfig: styleConfig() });

    useBookStore.getState().renameBook('book-rename', 'Новое название');

    const names = useLibraryStore.getState().overlay.stylePresets.map(preset => preset.name);
    expect(names).toContain('Манера: Новое название');
    expect(names).not.toContain(PRESET);
    // Связь «книга → манера» держится на имени: без этой правки книга потеряла бы манеру.
    expect(useBookStore.getState().currentBook?.styleConfig?.selectedAuthors[0].authorName).toBe(
      'Манера: Новое название'
    );
    expect(showInfo).toHaveBeenCalledWith('«Манера: Старое название» переименована в Библиотеке');
  });

  it('без записи в Библиотеке манера книги не меняется и тоста нет', async () => {
    const { useBookStore } = await setup({ styleConfig: styleConfig() });

    useBookStore.getState().renameBook('book-rename', 'Новое название');

    expect(useBookStore.getState().currentBook?.styleConfig?.selectedAuthors[0].authorName).toBe(
      PRESET
    );
    expect(showInfo).not.toHaveBeenCalled();
  });
});
