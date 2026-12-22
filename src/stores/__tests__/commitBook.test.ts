import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useBookStore } from '../useBookStore';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
  useBookStore.setState({ currentBook: null, bookList: [], lastQuotaError: null, lastStorageError: null });
});

describe('единый путь сохранения книги', () => {
  it('ошибка записи через действие стора попадает в баннер, а не теряется', () => {
    const book = useBookStore.getState().createNewBook('Книга', 'Мистика', 'Идея');
    expect(book.id).toBeTruthy();
    const local = localStorage as Storage;
    vi.spyOn(local, 'setItem').mockImplementation(() => {
      throw new Error('доступ к хранилищу запрещён');
    });

    useBookStore.getState().addTerm({ term: 'АК', definition: 'Арка' });

    expect(useBookStore.getState().lastStorageError).toContain('доступ');
  });

  it('ошибка записи в действии книги тоже попадает в баннер', () => {
    const book = useBookStore.getState().createNewBook('Книга', 'Мистика', 'Идея');
    const chapterId = book.chapters[0].id;
    const local = localStorage as Storage;
    vi.spyOn(local, 'setItem').mockImplementation(() => {
      throw new Error('диск переполнен');
    });

    useBookStore.getState().updateChapterTitle(chapterId, 'Новое название', { source: 'author' });

    expect(useBookStore.getState().lastStorageError).toContain('диск');
  });

  it('переполнение квоты помечается отдельно от прочих ошибок', () => {
    useBookStore.getState().createNewBook('Книга', 'Мистика', 'Идея');
    const local = localStorage as Storage;
    vi.spyOn(local, 'setItem').mockImplementation(() => {
      const error = new Error('квота');
      error.name = 'QuotaExceededError';
      throw error;
    });

    useBookStore.getState().addTerm({ term: 'АК', definition: 'Арка' });

    expect(useBookStore.getState().lastQuotaError).toBeTruthy();
    expect(useBookStore.getState().lastStorageError).toBeNull();
  });
});
