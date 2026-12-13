import { describe, expect, it } from 'vitest';
import { ensureChapter } from '../continuousChapterPrep';
import { useBookStore } from '../../stores/useBookStore';
import { makeBook, makeChapter } from '../../test/factories';

/**
 * Прогон принадлежит книге, с которой стартовал. Если открыта другая,
 * `ensureChapter` не должен ни находить, ни создавать главу в ней.
 */
describe('ensureChapter', () => {
  it('не отдаёт главу чужой книги', () => {
    const book = makeBook({ id: 'book-a', chapters: [makeChapter({ number: 1 })] });
    useBookStore.setState({ currentBook: book });

    expect(ensureChapter(1, 'book-a')?.number).toBe(1);
    expect(ensureChapter(1, 'book-b')).toBeNull();
  });
});
