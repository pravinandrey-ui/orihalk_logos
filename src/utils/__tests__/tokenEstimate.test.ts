import { describe, it, expect } from 'vitest';
import { estimateChapterTokens } from '../tokenEstimate';
import { estimateWordsToTokens } from '../chapterVolume';
import type { Book, ChapterWordRange } from '../../types/book';
import type { PipelineStage } from '../../types/pipeline';

function makeStage(partial: Partial<PipelineStage> & { id: string }): PipelineStage {
  return {
    agentId: 'writer',
    kind: 'prose',
    label: 'Этап',
    icon: 'pen',
    enabled: true,
    ...partial,
  };
}

function makeBook(partial: Partial<Book> = {}): Book {
  return {
    id: 'b1',
    title: 'Книга',
    genre: 'Фэнтези',
    synopsis: 'Синопсис',
    createdAt: 0,
    updatedAt: 0,
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [],
    ...partial,
  } as Book;
}

const range: ChapterWordRange = { min: 800, max: 1600 };
const bookWithChapter = makeBook({
  chapters: [
    {
      id: 'ch1',
      number: 1,
      title: 'Глава 1',
      plan: 'План главы',
      content: 'Текст первой главы для контекста.',
    },
  ],
} as Partial<Book>);

describe('estimateChapterTokens', () => {
  it('is completely free when every stage runs in an external chat', () => {
    const stages = [
      makeStage({ id: 'plan', mode: 'external' }),
      makeStage({ id: 'text', mode: 'external' }),
    ];
    const estimate = estimateChapterTokens(stages, bookWithChapter, range, false);

    expect(estimate.input).toBe(0);
    expect(estimate.output).toBe(0);
    expect(estimate.total).toBe(0);
    expect(estimate.freeStages).toBe(2);
    expect(estimate.stages.every(stage => stage.free && stage.total === 0)).toBe(true);
  });

  it('adds input and output for API stages', () => {
    const stages = [makeStage({ id: 'text', mode: 'api' })];
    const estimate = estimateChapterTokens(stages, bookWithChapter, range, true);

    expect(estimate.input).toBeGreaterThan(0);
    expect(estimate.output).toBe(estimateWordsToTokens(range.max));
    expect(estimate.total).toBe(estimate.input + estimate.output);
    expect(estimate.freeStages).toBe(0);
    expect(estimate.stages).toHaveLength(1);
    expect(estimate.stages[0]).toMatchObject({ id: 'text', free: false });
    expect(estimate.stages[0].input).toBe(estimate.input);
  });

  it('grows the output with the chapter volume', () => {
    const stages = [makeStage({ id: 'text', mode: 'api' })];
    const small = estimateChapterTokens(stages, bookWithChapter, { min: 500, max: 1000 }, true);
    const large = estimateChapterTokens(stages, bookWithChapter, { min: 500, max: 5000 }, true);

    expect(large.output).toBeGreaterThan(small.output);
    expect(large.total).toBeGreaterThan(small.total);
  });

  it('counts only enabled free stages, keeping paid output', () => {
    const stages = [
      makeStage({ id: 'plan', mode: 'external' }),
      makeStage({ id: 'text', mode: 'api' }),
      makeStage({ id: 'off', mode: 'external', enabled: false }),
    ];
    const estimate = estimateChapterTokens(stages, bookWithChapter, range, true);

    expect(estimate.freeStages).toBe(1);
    // Есть платный этап → ответ учитывается, несмотря на бесплатный план.
    expect(estimate.output).toBeGreaterThan(0);
  });

  it('treats auto as free without an API key and paid with one', () => {
    const stages = [makeStage({ id: 'text', mode: 'auto' })];

    const withoutKey = estimateChapterTokens(stages, bookWithChapter, range, false);
    expect(withoutKey.total).toBe(0);
    expect(withoutKey.freeStages).toBe(1);

    const withKey = estimateChapterTokens(stages, bookWithChapter, range, true);
    expect(withKey.freeStages).toBe(0);
    expect(withKey.output).toBeGreaterThan(0);
  });

  it('returns zeroes for an empty stage list', () => {
    const estimate = estimateChapterTokens([], bookWithChapter, range, true);
    expect(estimate).toEqual({ input: 0, output: 0, total: 0, freeStages: 0, stages: [] });
  });

  it('counts the chapter text as input for the world keeper and JSON answers', () => {
    const world = makeStage({
      id: 'world',
      agentId: 'entityExtractor',
      kind: 'world',
      mode: 'api',
    });
    const prose = makeStage({ id: 'text', kind: 'prose', mode: 'api' });

    const worldEstimate = estimateChapterTokens([world], bookWithChapter, range, true);
    const proseEstimate = estimateChapterTokens([prose], bookWithChapter, range, true);

    // Хранитель мира получает всю главу на вход и отдаёт JSON-дифф со цитатами:
    // вход заметно больше, чем у Writer (план + стиль без текста главы), а ответ
    // считается не как проза, а по типичному объёму JSON.
    expect(worldEstimate.input).toBeGreaterThan(proseEstimate.input);
    expect(worldEstimate.output).toBeGreaterThan(0);
    expect(worldEstimate.output).toBeLessThan(proseEstimate.output);
  });

  it('keeps the per-stage breakdown aligned with the totals', () => {
    const stages = [
      makeStage({ id: 'plan', kind: 'plan', agentId: 'outliner', mode: 'api' }),
      makeStage({ id: 'text', kind: 'prose', mode: 'api' }),
      makeStage({ id: 'world', kind: 'world', agentId: 'entityExtractor', mode: 'external' }),
    ];
    const estimate = estimateChapterTokens(stages, bookWithChapter, range, true);

    expect(estimate.stages.map(stage => stage.id)).toEqual(['plan', 'text', 'world']);
    expect(estimate.stages.reduce((sum, stage) => sum + stage.input, 0)).toBe(estimate.input);
    expect(estimate.stages.reduce((sum, stage) => sum + stage.output, 0)).toBe(estimate.output);
    expect(estimate.stages[2]).toMatchObject({ free: true, input: 0, output: 0 });
  });
});
