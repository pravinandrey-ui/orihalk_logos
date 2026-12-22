import { describe, it, expect } from 'vitest';
import type { Book, Chapter } from '../../types/book';
import {
  applyReviewHunks,
  createReviewCopyPackage,
  incomingReviewComments,
  newReviewComments,
  parseReviewCopyPackage,
  prepareReviewerCopy,
  reviewDiffHunks,
  serializeReviewCopy,
} from '../reviewCopy';

function chapter(overrides: Partial<Chapter> = {}): Chapter {
  return {
    id: 'c1',
    number: 1,
    title: 'Глава 1',
    plan: '',
    content: 'Первое предложение. Второе предложение.',
    entitiesChanged: [],
    contentHistory: [],
    wordCount: 5,
    ...overrides,
  };
}

function book(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Тихий город',
    genre: 'Детектив',
    synopsis: '',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [chapter(), chapter({ id: 'c2', number: 2, title: 'Глава 2', content: 'Третья.' })],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  } as Book;
}

describe('reviewCopy', () => {
  it('собирает и читает пакет выбранных глав с базой и без Библии', () => {
    const pkg = createReviewCopyPackage(book(), { chapterIds: ['c1'], includeBible: false });
    expect(pkg.baseBookId).toBe('book-1');
    expect(pkg.book.chapters.map(ch => ch.id)).toEqual(['c1']);
    expect(pkg.includeBible).toBe(false);
    const parsed = parseReviewCopyPackage(serializeReviewCopy(pkg));
    expect(parsed?.baseBookId).toBe('book-1');
    expect(parsed?.book.chapters).toHaveLength(1);
  });

  it('не принимает посторонний JSON', () => {
    expect(parseReviewCopyPackage('{"format":"book"}')).toBeNull();
    expect(parseReviewCopyPackage('не json')).toBeNull();
  });

  it('без Библии не отдаёт словарь, канон, бриф, историю версий и бухгалтерию', () => {
    const source = book({
      terms: [{ id: 't1', term: 'АК', definition: 'Арка', kind: 'abbr' }],
      canon: { pov: 'Иван', facts: ['Секретный факт'] },
      creativeBrief: { premise: 'Личный замысел' } as Book['creativeBrief'],
      dailyProgress: { day: '2026-12-16', startChars: 1 },
      dailyHistory: { '2026-12-15': 100 },
      dailyChapterHistory: { '2026-12-15': { c1: 100 } },
      chapters: [
        chapter({
          reviewComments: [
            {
              id: 'note-1',
              quote: 'Первое предложение.',
              start: 0,
              end: 18,
              severity: 'P2',
              status: 'open',
              source: 'author',
              text: 'Личная заметка автора',
              createdAt: 1,
            },
          ],
          contentHistory: [
            {
              id: 'v1',
              timestamp: 1,
              content: 'Старый черновик',
              wordCount: 2,
            },
          ],
          historyCount: 1,
          analysisPayload: { critic: 'Служебный разбор', updatedAt: 1 },
        }),
      ],
    });

    const pkg = createReviewCopyPackage(source, { includeBible: false });
    expect(pkg.book.terms).toBeUndefined();
    expect(pkg.book.canon).toBeUndefined();
    expect(pkg.book.creativeBrief).toBeUndefined();
    expect(pkg.book.dailyProgress).toBeUndefined();
    expect(pkg.book.dailyHistory).toBeUndefined();
    expect(pkg.book.dailyChapterHistory).toBeUndefined();
    expect(pkg.book.chapters[0].contentHistory).toEqual([]);
    expect(pkg.book.chapters[0].historyCount).toBeUndefined();
    expect(pkg.book.chapters[0].analysisPayload).toBeUndefined();
    expect(pkg.book.chapters[0].reviewComments).toBeUndefined();

    const withBible = createReviewCopyPackage(source, { includeBible: true });
    expect(withBible.book.terms).toEqual(source.terms);
    expect(withBible.book.canon).toBeUndefined();
  });

  it('отвергает повреждённые главы и сущности в пакете', () => {
    const pkg = JSON.parse(serializeReviewCopy(createReviewCopyPackage(book()))) as {
      book: { chapters: unknown[]; entities: unknown };
    };
    const badChapter = JSON.parse(JSON.stringify(pkg));
    badChapter.book.chapters = [null];
    expect(parseReviewCopyPackage(JSON.stringify(badChapter))).toBeNull();

    const badEntities = JSON.parse(JSON.stringify(pkg));
    badEntities.book.entities = null;
    expect(parseReviewCopyPackage(JSON.stringify(badEntities))).toBeNull();
  });

  it('делает копию рецензента с новым id и происхождением', () => {
    const pkg = createReviewCopyPackage(book());
    const copy = prepareReviewerCopy(pkg, 'copy-1', 123);
    expect(copy.id).toBe('copy-1');
    expect(copy.reviewOrigin?.baseBookId).toBe('book-1');
    const returned = createReviewCopyPackage(copy);
    expect(returned.baseBookId).toBe('book-1');
    expect(returned.baseTitle).toBe('Тихий город');
  });

  it('делит различия на принимаемые фрагменты и собирает выбранное', () => {
    const current = 'Первое предложение. Второе предложение.';
    const incoming = 'Первое предложение. Второе исправленное предложение.';
    const hunks = reviewDiffHunks(current, incoming);
    const changed = hunks.filter(hunk => hunk.changed);
    expect(changed.length).toBeGreaterThan(0);
    expect(applyReviewHunks(hunks, new Set())).toBe(current);
    expect(
      applyReviewHunks(
        hunks,
        new Set(changed.map(hunk => hunk.id))
      )
    ).toBe(incoming);
  });

  it('добавляет только новые комментарии рецензента', () => {
    const current = chapter({
      reviewComments: [
        {
          id: 'old',
          quote: 'Первое предложение.',
          start: 0,
          end: 18,
          severity: 'P1',
          status: 'open',
          source: 'author',
          text: 'Старый',
          createdAt: 1,
        },
      ],
    });
    const incoming = chapter({
      reviewComments: [
        ...(current.reviewComments ?? []),
        {
          id: 'new',
          quote: 'Второе предложение.',
          start: 19,
          end: 37,
          severity: 'P2',
          status: 'open',
          source: 'beta',
          text: 'Новое замечание',
          createdAt: 2,
        },
      ],
    });
    const incomingOnly = incomingReviewComments(current, incoming);
    expect(incomingOnly).toHaveLength(1);
    expect(incomingOnly[0].id).toBe('new');
    const comments = newReviewComments(current, incoming);
    expect(comments).toHaveLength(1);
    expect(comments[0].quote).toBe('Второе предложение.');
    expect(comments[0].text).toBe('Новое замечание');
  });
});
