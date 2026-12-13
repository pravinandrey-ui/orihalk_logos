import { describe, expect, it } from 'vitest';
import { checkRevisionApplyTarget } from '../revisionApplyGuard';
import { makeBook, makeChapter } from '../../test/factories';

describe('checkRevisionApplyTarget', () => {
  const chapter = makeChapter({ id: 'ch-1', content: 'Исходный текст главы.' });
  const book = makeBook({ id: 'book-1', chapters: [chapter] });
  const target = {
    bookId: book.id,
    chapterId: chapter.id,
    originalText: chapter.content ?? '',
  };

  it('разрешает применение к той же книге и тому же тексту', () => {
    expect(checkRevisionApplyTarget(target, book)).toBeNull();
  });

  it('закрывает ревизию чужой книги', () => {
    expect(checkRevisionApplyTarget(target, { ...book, id: 'book-2' })).toBe('book');
    expect(checkRevisionApplyTarget(target, null)).toBe('book');
  });

  it('не применяет к удалённой главе', () => {
    expect(
      checkRevisionApplyTarget(target, { ...book, chapters: [] })
    ).toBe('chapter');
  });

  it('не применяет поверх правки автора', () => {
    const edited = makeChapter({ id: chapter.id, content: 'Автор уже исправил текст.' });
    expect(checkRevisionApplyTarget(target, { ...book, chapters: [edited] })).toBe('text');
  });
});
