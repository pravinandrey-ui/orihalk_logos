import { describe, it, expect } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories';
import type { FinalePlanResult } from '../../types/finale';
import {
  MAX_RUN_CHAPTERS,
  capContinueChapters,
  describePlanAddedChapters,
  planAddedChapters,
} from '../continuousFinaleContinue';

/**
 * «План финала добавил главы»: прогон может продолжить их сам, но только по
 * решению автора и только в пределах лимита.
 */
function plan(chapters: FinalePlanResult['chapters'], delta = 0): FinalePlanResult {
  return {
    mode: 'closed',
    completeness: 60,
    verdict: 'Открытых линий: 2',
    suggestions: [],
    threads: [],
    chapters,
    chapterCountDelta: delta,
  };
}

function bookWithPlan(lastPlan?: FinalePlanResult) {
  return makeBook({
    chapters: [1, 2, 3, 4].map(number =>
      makeChapter({ number, plan: `План ${number}.`, content: `Текст ${number}.` })
    ),
    finaleConfig: lastPlan ? { lastPlan } : undefined,
  });
}

describe('planAddedChapters', () => {
  it('считает только главы за пределами уже существующих', () => {
    const book = bookWithPlan(
      plan([
        { number: 3, title: 'Правка', plan: '', closes: [], kind: 'changed' },
        { number: 5, title: 'Развязка', plan: '', closes: ['Маяк'], kind: 'new' },
        { number: 6, title: 'Эпилог', plan: '', closes: ['Крис'], kind: 'new' },
      ])
    );
    expect(planAddedChapters(book, 4)).toBe(2);
  });

  it('план без новых номеров опирается на счётчик разницы', () => {
    const book = bookWithPlan(plan([], 3));
    expect(planAddedChapters(book, 4)).toBe(3);
  });

  it('без плана продолжать нечего', () => {
    expect(planAddedChapters(bookWithPlan(), 4)).toBe(0);
  });

  it('сокращение книги не считается добавлением', () => {
    const book = bookWithPlan(plan([], -2));
    expect(planAddedChapters(book, 4)).toBe(0);
  });
});

describe('capContinueChapters', () => {
  it('держит лимит прогона сверху', () => {
    expect(capContinueChapters(8, 4)).toBe(8);
    expect(capContinueChapters(30, 4)).toBe(MAX_RUN_CHAPTERS - 4);
  });

  it('исчерпанный лимит не даёт продолжения', () => {
    expect(capContinueChapters(3, MAX_RUN_CHAPTERS)).toBe(0);
  });

  it('ноль и мусор не превращаются в продолжение', () => {
    expect(capContinueChapters(0, 2)).toBe(0);
    expect(capContinueChapters(Number.NaN, 2)).toBe(0);
  });
});

describe('describePlanAddedChapters', () => {
  it('называет добавленные главы и закрываемые линии', () => {
    const book = bookWithPlan(
      plan([
        { number: 5, title: 'Маяк', plan: '', closes: ['Маяк'], kind: 'new' },
        { number: 6, title: 'Крис', plan: '', closes: ['Крис'], kind: 'new' },
      ])
    );
    expect(describePlanAddedChapters(book, 4)).toBe(
      'План добавил главы 5 и 6 (закрывают линии «Маяк» и «Крис»).'
    );
  });

  it('одна глава — единственное число', () => {
    const book = bookWithPlan(
      plan([{ number: 5, title: 'Развязка', plan: '', closes: [], kind: 'new' }])
    );
    expect(describePlanAddedChapters(book, 4)).toBe('План добавил главу 5.');
  });

  it('план без новых глав вопроса не задаёт', () => {
    const book = bookWithPlan(plan([{ number: 2, title: '', plan: '', closes: [], kind: 'changed' }]));
    expect(describePlanAddedChapters(book, 4)).toBe('');
  });
});
