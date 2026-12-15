import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Book } from '../../types/book';
import type { BookAct } from '../../types/plotLine';
import { useBookStore } from '../useBookStore';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeBook } from '../../test/factories';

beforeEach(() => {
  vi.resetModules();
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useBookStore: карта актов из архитектора', () => {
  it('applyBookOutline сохраняет карту актов вместе с главами', () => {
    const store = useBookStore.getState();
    const book = makeBook({ id: 'acts-book', title: 'Акты' }) as Book;
    useBookStore.setState({ currentBook: book, bookList: [] });

    const acts: BookAct[] = [
      { number: 1, title: 'Завязка', fromChapter: 1, toChapter: 2 },
      { number: 2, title: 'Развязка', fromChapter: 3, toChapter: 4 },
    ];
    store.applyBookOutline(
      [
        { title: 'Глава 1', plan: 'План 1.' },
        { title: 'Глава 2', plan: 'План 2.' },
        { title: 'Глава 3', plan: 'План 3.' },
        { title: 'Глава 4', plan: 'План 4.' },
      ],
      acts
    );

    const updated = useBookStore.getState().currentBook;
    expect(updated?.chapters).toHaveLength(4);
    expect(updated?.acts).toEqual(acts);
    // Без карты актов прежнее значение не стирается.
    store.applyBookOutline([{ title: 'Новая глава', plan: 'План.' }]);
    expect(useBookStore.getState().currentBook?.acts).toEqual(acts);
  });
});
