import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories';
import { serviceStagesForView } from '../serviceStageStatus';

/**
 * Статус служебных этапов — только провенанс документа.
 *
 * Второго учёта нет: паспорт главы читается по `chapter.summary`, компактор — по
 * `book.lastCompactedChapter`, финализатор — по `book.finaleConfig.lastPlan`.
 * У аудитора финала поля провенанса в схеме нет — он всегда `idle`.
 */

function stateOf(id: string, args: Parameters<typeof serviceStagesForView>[0]) {
  return serviceStagesForView(args).find(row => row.id === id)?.state;
}

describe('serviceStagesForView', () => {
  it('пустая книга не падает: все строки idle, названия и «когда» заполнены', () => {
    const rows = serviceStagesForView({ book: null, chapter: undefined });
    expect(rows.map(row => row.id)).toEqual([
      'chapterMeta',
      'bibleCompactor',
      'finalizer',
      'finaleAuditor',
    ]);
    for (const row of rows) {
      expect(row.state).toBe('idle');
      expect(row.label.trim().length).toBeGreaterThan(0);
      expect(row.when.trim().length).toBeGreaterThan(0);
    }
  });

  it('паспорт главы — по факту итога, включая ручной', () => {
    const chapter = makeChapter({ summary: 'Итог главы своими словами.' });
    expect(stateOf('chapterMeta', { book: makeBook(), chapter })).toBe('done');
    expect(
      stateOf('chapterMeta', { book: makeBook(), chapter: makeChapter({ summary: '   ' }) })
    ).toBe('idle');
  });

  it('компактор Библии — по lastCompactedChapter', () => {
    expect(stateOf('bibleCompactor', { book: makeBook(), chapter: undefined })).toBe('idle');
    expect(
      stateOf('bibleCompactor', {
        book: makeBook({ lastCompactedChapter: 3 }),
        chapter: undefined,
      })
    ).toBe('done');
  });

  it('финализатор — по finaleConfig.lastPlan', () => {
    expect(stateOf('finalizer', { book: makeBook(), chapter: undefined })).toBe('idle');
    expect(
      stateOf('finalizer', {
        book: makeBook({ finaleConfig: { lastPlan: {} as never } }),
        chapter: undefined,
      })
    ).toBe('done');
  });

  it('аудитор финала всегда idle: поля провенанса в схеме книги нет', () => {
    expect(
      stateOf('finaleAuditor', {
        book: makeBook({ finaleConfig: { lastPlan: {} as never } }),
        chapter: makeChapter({ summary: 'Итог.' }),
      })
    ).toBe('idle');
  });

  /**
   * У сборника нет финала книги: `hasBookFinale === false` — это не «нет
   * провенанса», а «этапов не бывает». Строки «Финализатор» и «Аудитор финала»
   * в чек-листе сборника были бы вечным шумом про несделанное.
   */
  it('у сборника нет строк финала книги, у книги — есть', () => {
    const collection = serviceStagesForView({
      book: makeBook({ kind: 'collection' }),
      chapter: undefined,
    });
    expect(collection.map(row => row.id)).toEqual(['chapterMeta', 'bibleCompactor']);

    const book = serviceStagesForView({ book: makeBook({ kind: 'book' }), chapter: undefined });
    expect(book.map(row => row.id)).toEqual([
      'chapterMeta',
      'bibleCompactor',
      'finalizer',
      'finaleAuditor',
    ]);
  });

  it('pendingAgentId переводит строку в waiting', () => {
    const rows = serviceStagesForView({
      book: makeBook(),
      chapter: makeChapter({ summary: 'Итог.' }),
      pendingAgentId: 'chapterMeta',
    });
    expect(rows.find(row => row.id === 'chapterMeta')?.state).toBe('waiting');
    expect(rows.find(row => row.id === 'bibleCompactor')?.state).toBe('idle');
  });
});
