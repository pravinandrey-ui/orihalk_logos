import { describe, it, expect } from 'vitest';
import { hasStageMark, isStageDone } from '../stageStatus';
import type { Book, ChapterStageMarks } from '../../types/book';
import type { PipelineStage } from '../../types/pipeline';

function stage(partial: Partial<PipelineStage> & { id: string; agentId: string }): PipelineStage {
  return { kind: 'analysis', label: 'Этап', icon: 'pen', enabled: true, ...partial } as PipelineStage;
}

function makeBook(actualizedUpTo = 0, marks?: ChapterStageMarks): Book {
  return {
    id: 'b1',
    title: 'Книга',
    genre: 'Фэнтези',
    synopsis: '',
    bibleActualizedUpTo: actualizedUpTo,
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [
      { id: 'ch1', number: 1, title: 'Первая', content: 'Текст', plan: 'План', stageMarks: marks },
      { id: 'ch2', number: 2, title: 'Вторая', content: '', plan: '' },
    ],
  } as unknown as Book;
}

describe('isStageDone', () => {
  it('keeps the three analysis stages independent', () => {
    const book = makeBook(1, { analysis: { critic: 1, betaReader: 2 } });
    const chapter = book.chapters[0];

    expect(isStageDone(stage({ id: 'a', agentId: 'critic' }), book, chapter)).toBe(true);
    expect(isStageDone(stage({ id: 'b', agentId: 'betaReader' }), book, chapter)).toBe(true);
    expect(isStageDone(stage({ id: 'c', agentId: 'continuityChecker' }), book, chapter)).toBe(false);
  });

  it('keeps revision stages independent from analysis', () => {
    const book = makeBook(1, { revision: { editor: 1 } });
    const chapter = book.chapters[0];
    expect(
      isStageDone(stage({ id: 'r', agentId: 'editor', kind: 'revision' }), book, chapter)
    ).toBe(true);
    expect(
      isStageDone(stage({ id: 'r2', agentId: 'reviser', kind: 'revision' }), book, chapter)
    ).toBe(false);
    // Отметка ревизии не закрывает одноимённый этап анализа.
    expect(
      isStageDone(stage({ id: 'e', agentId: 'editor', kind: 'analysis' }), book, chapter)
    ).toBe(false);
  });

  it('reads plan, prose and world provenance from the book', () => {
    const book = makeBook(1);
    const [first, second] = book.chapters;
    expect(isStageDone(stage({ id: 'p', agentId: 'outliner', kind: 'plan' }), book, first)).toBe(
      true
    );
    expect(isStageDone(stage({ id: 't', agentId: 'writer', kind: 'prose' }), book, first)).toBe(
      true
    );
    expect(
      isStageDone(stage({ id: 'w', agentId: 'entityExtractor', kind: 'world' }), book, first)
    ).toBe(true);
    // Вторая глава пуста — её этапы не выполнены.
    expect(isStageDone(stage({ id: 't2', agentId: 'writer', kind: 'prose' }), book, second)).toBe(
      false
    );
  });

  it('keeps marks of one chapter from closing another', () => {
    const book = makeBook(1, { analysis: { critic: 1 } });
    const [, second] = book.chapters;
    expect(isStageDone(stage({ id: 'a', agentId: 'critic' }), book, second)).toBe(false);
  });

  it('returns false without a book', () => {
    expect(isStageDone(stage({ id: 'a', agentId: 'critic' }), null, undefined)).toBe(false);
  });
});

describe('hasStageMark', () => {
  it('answers for the given kind only', () => {
    const chapter = makeBook(1, { revision: { reviser: 5 } }).chapters[0];
    expect(hasStageMark(chapter, 'revision', 'reviser')).toBe(true);
    expect(hasStageMark(chapter, 'analysis', 'reviser')).toBe(false);
    expect(hasStageMark(undefined, 'analysis', 'reviser')).toBe(false);
  });

  it('считает отметку устаревшей после правки текста', () => {
    const chapter = {
      ...makeBook(1, { analysis: { critic: 100 } }).chapters[0],
      contentUpdatedAt: 200,
    };
    expect(hasStageMark(chapter, 'analysis', 'critic')).toBe(false);
    // Правка случилась до анализа — отметка снова актуальна.
    chapter.contentUpdatedAt = 50;
    expect(hasStageMark(chapter, 'analysis', 'critic')).toBe(true);
  });
});
