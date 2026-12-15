import { describe, it, expect } from 'vitest';
import { collectBookIssues } from '../bookDiagnostics';
import { makeBook, makeChapter } from '../../test/factories/book';

/**
 * Диагностика — это счётчики и ссылки на место, а не вторая копия рукописи.
 * Замечание с осиротевшей цитатой раньше переписывало в `detail` и цитату,
 * и текст комментария: текст автора уходил в панель диагностики без нужды.
 */
const AUTHOR_QUOTE = 'Ивар тихо сказал, что уйдёт в лес, где пахнет смолой и дождём.';
const COMMENT_TEXT = 'Авторская ремарка про сцену в лесу, которую никто не просил показывать.';

describe('collectBookIssues: диагностика без текста автора', () => {
  it('сигнал об осиротевшем замечании не несёт цитату и текст', () => {
    const book = makeBook({
      chapters: [
        makeChapter({
          content: 'Глава написана автором и никуда не отправлялась.',
          reviewComments: [
            {
              id: 'comment-1',
              quote: AUTHOR_QUOTE,
              start: 0,
              end: AUTHOR_QUOTE.length,
              severity: 'P1',
              status: 'open',
              source: 'critic',
              text: COMMENT_TEXT,
              orphaned: true,
              createdAt: 1,
            },
          ],
        }),
      ],
    });

    const issues = collectBookIssues(book);
    const serialized = JSON.stringify(issues);

    expect(issues.some(issue => issue.code === 'review-comment-orphaned')).toBe(true);
    expect(serialized).not.toContain(AUTHOR_QUOTE);
    expect(serialized).not.toContain(COMMENT_TEXT);
  });
});
