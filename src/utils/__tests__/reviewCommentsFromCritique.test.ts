import { describe, expect, it } from 'vitest';
import { commentsFromCritique } from '../reviewCommentsFromCritique';
import type { CritiqueResult } from '../../types/agent';
import type { ReviewComment } from '../../types/reviewComment';

const CONTENT = 'Свет маяка дрожал на воде. Сомов нашёл письмо.';

function critique(overrides: Partial<CritiqueResult> = {}): CritiqueResult {
  return {
    pacingScore: 7,
    dialogueScore: 7,
    emotionalImpactScore: 7,
    analysisSummary: '',
    strengths: [],
    weaknesses: [],
    concreteSuggestions: [],
    ...overrides,
  } as CritiqueResult;
}

describe('commentsFromCritique', () => {
  it('создаёт комментарий по найденной цитате', () => {
    const comments = commentsFromCritique(
      CONTENT,
      critique({
        genreFindings: [
          {
            check: 'улика появилась до разгадки',
            verdict: 'fail',
            evidence: 'Сомов нашёл письмо.',
            suggestion: 'Показать письмо раньше.',
          },
        ],
      })
    );
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({
      quote: 'Сомов нашёл письмо.',
      severity: 'P1',
      source: 'critic',
    });
  });

  it('не создаёт комментарий без цитаты или с цитатой вне текста', () => {
    const comments = commentsFromCritique(
      CONTENT,
      critique({
        genreFindings: [
          { check: 'без цитаты', verdict: 'fail' },
          { check: 'цитата вне текста', verdict: 'fail', evidence: 'другой текст' },
        ],
      })
    );
    expect(comments).toEqual([]);
  });

  it('не дублирует уже существующий комментарий критика', () => {
    const existing: ReviewComment[] = [
      {
        id: 'rc1',
        quote: 'Сомов нашёл письмо.',
        start: 24,
        end: 42,
        severity: 'P1',
        status: 'open',
        source: 'critic',
        text: 'улика появилась до разгадки — Показать письмо раньше.',
        createdAt: 1,
      },
    ];
    const comments = commentsFromCritique(
      CONTENT,
      critique({
        genreFindings: [
          {
            check: 'улика появилась до разгадки',
            verdict: 'fail',
            evidence: 'Сомов нашёл письмо.',
            suggestion: 'Показать письмо раньше.',
          },
        ],
      }),
      existing
    );
    expect(comments).toEqual([]);
  });
});
