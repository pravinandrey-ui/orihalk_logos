import { beforeEach, describe, expect, it } from 'vitest';
import { useBookStore } from '../useBookStore';
import { stubWebStorage } from '../../test/helpers/storage';
import type { ReviewComment } from '../../types/reviewComment';

beforeEach(() => {
  stubWebStorage();
  useBookStore.getState().createNewBook('Комментарии', 'Мистика', 'Идея');
});

describe('updateChapterContent: якоря комментариев', () => {
  it('пересчитывает сдвиг после вставки выше', () => {
    const book = useBookStore.getState().currentBook!;
    const chapter = book.chapters[0];
    const quote = 'Свет дрожал на воде.';
    const content = `Начало. ${quote}`;
    const start = content.indexOf(quote);
    const comment: ReviewComment = {
      id: 'rc1',
      quote,
      start,
      end: start + quote.length,
      severity: 'P1',
      status: 'open',
      source: 'critic',
      text: 'Клише.',
      createdAt: 1,
    };
    useBookStore.setState({
      currentBook: {
        ...book,
        chapters: [{ ...chapter, content, reviewComments: [comment] }],
      },
    });

    useBookStore.getState().updateChapterContent(chapter.id, `Пролог. ${content}`);
    const next = useBookStore.getState().currentBook!.chapters[0];
    expect(next.reviewComments?.[0].start).toBe(next.content.indexOf(quote));
    expect(next.reviewComments?.[0].orphaned).toBe(false);
  });

  it('добавляет комментарий', () => {
    const book = useBookStore.getState().currentBook!;
    const chapter = book.chapters[0];
    useBookStore.getState().addReviewComment(chapter.id, {
      id: 'rc3',
      quote: 'Текст.',
      start: 0,
      end: 6,
      severity: 'P1',
      status: 'open',
      source: 'author',
      text: 'Новый.',
      createdAt: 1,
    });
    expect(useBookStore.getState().currentBook!.chapters[0].reviewComments).toHaveLength(1);
  });

  it('меняет статус и удаляет комментарий', () => {
    const book = useBookStore.getState().currentBook!;
    const chapter = book.chapters[0];
    const comment: ReviewComment = {
      id: 'rc2',
      quote: 'Текст.',
      start: 0,
      end: 6,
      severity: 'P1',
      status: 'open',
      source: 'critic',
      text: 'Замечание.',
      createdAt: 1,
    };
    useBookStore.setState({
      currentBook: {
        ...book,
        chapters: [{ ...chapter, content: 'Текст.', reviewComments: [comment] }],
      },
    });
    const store = useBookStore.getState();
    store.setReviewCommentStatus(chapter.id, 'rc2', 'ignored');
    expect(useBookStore.getState().currentBook!.chapters[0].reviewComments?.[0].status).toBe(
      'ignored'
    );
    store.removeReviewComment(chapter.id, 'rc2');
    expect(
      useBookStore.getState().currentBook!.chapters[0].reviewComments
    ).toBeUndefined();
  });

  it('жанровое нарушение с цитатой становится комментарием', () => {
    const book = useBookStore.getState().currentBook!;
    const chapter = book.chapters[0];
    useBookStore.setState({
      currentBook: { ...book, chapters: [{ ...chapter, content: 'Сомов нашёл письмо.' }] },
    });
    const critique = JSON.stringify({
      pacingScore: 7,
      dialogueScore: 7,
      emotionalImpactScore: 7,
      analysisSummary: '',
      strengths: [],
      weaknesses: [],
      concreteSuggestions: [],
      genreFindings: [
        {
          check: 'улика появилась до разгадки',
          verdict: 'fail',
          evidence: 'Сомов нашёл письмо.',
        },
      ],
    });
    useBookStore.getState().setChapterAnalysisPayload(chapter.id, { critic: critique, textUpdatedAt: 1 });
    const comments = useBookStore.getState().currentBook!.chapters[0].reviewComments;
    expect(comments?.[0]).toMatchObject({ quote: 'Сомов нашёл письмо.', source: 'critic' });
  });
});
