import { describe, it, expect } from 'vitest';
import { estimateRunTokens } from '../runEstimate';
import { estimateChapterTokens } from '../tokenEstimate';
import { makeBook, makeChapter } from '../../test/factories';
import type { ChapterWordRange } from '../../types/book';
import type { PipelineStage } from '../../types/pipeline';

/**
 * Оценка прогона — это «на главу × число глав», без собственных формул.
 * Тест держит главное: цифра в диалоге запуска совпадает с той, что посчитали
 * бы по шагам, и что бесплатные этапы честно уменьшают её, а не показываются
 * нулём без объяснения.
 */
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

const range: ChapterWordRange = { min: 800, max: 1600 };
const book = makeBook({
  chapters: [makeChapter({ number: 1, content: 'Текст первой главы для контекста.' })],
});

const paidStages = [
  makeStage({ id: 'plan', kind: 'plan', agentId: 'outliner', mode: 'api' }),
  makeStage({ id: 'text', kind: 'prose', mode: 'api' }),
  makeStage({ id: 'world', kind: 'world', agentId: 'entityExtractor', mode: 'api' }),
];

describe('estimateRunTokens', () => {
  it('умножает оценку одной главы на размер прогона', () => {
    const perChapter = estimateChapterTokens(paidStages, book, range, true);
    const run = estimateRunTokens(paidStages, book, range, 3, true);

    expect(run.chapters).toBe(3);
    expect(run.inputTokens).toBe(perChapter.input * 3);
    expect(run.outputTokens).toBe(perChapter.output * 3);
    expect(run.totalTokens).toBe(run.inputTokens + run.outputTokens);
  });

  it('один прогон из одной главы совпадает с оценкой на главу', () => {
    const perChapter = estimateChapterTokens(paidStages, book, range, true);
    const run = estimateRunTokens(paidStages, book, range, 1, true);

    expect(run.totalTokens).toBe(perChapter.total);
    expect(run.freeStages).toBe(0);
  });

  it('дробное и нулевое число глав не даёт пустого прогона', () => {
    const single = estimateRunTokens(paidStages, book, range, 1, true);
    expect(estimateRunTokens(paidStages, book, range, 0, true).chapters).toBe(1);
    expect(estimateRunTokens(paidStages, book, range, 0.4, true).chapters).toBe(1);
    expect(estimateRunTokens(paidStages, book, range, 0, true).totalTokens).toBe(
      single.totalTokens
    );
  });

  it('внешний чат обнуляет расход и называет число бесплатных этапов', () => {
    const external = paidStages.map(stage => ({ ...stage, mode: 'external' as const }));
    const run = estimateRunTokens(external, book, range, 4, false);

    expect(run.totalTokens).toBe(0);
    expect(run.freeStages).toBe(3);
    expect(run.chapters).toBe(4);
  });

  it('без ключа этапы auto уходят во внешний чат и уменьшают цифру', () => {
    const auto = paidStages.map(stage => ({ ...stage, mode: 'auto' as const }));
    const withKey = estimateRunTokens(auto, book, range, 2, true);
    const withoutKey = estimateRunTokens(auto, book, range, 2, false);

    expect(withoutKey.totalTokens).toBe(0);
    expect(withoutKey.freeStages).toBe(3);
    expect(withKey.totalTokens).toBeGreaterThan(0);
    expect(withKey.freeStages).toBe(0);
  });

  it('оценка симметрична по этапам: смешанный канал оставляет только платные', () => {
    const mixed = [
      { ...paidStages[0], mode: 'external' as const },
      paidStages[1],
      { ...paidStages[2], mode: 'auto' as const },
    ];
    const run = estimateRunTokens(mixed, book, range, 2, false);
    const onlyProse = estimateRunTokens([paidStages[1]], book, range, 2, false);

    expect(run.freeStages).toBe(2);
    expect(run.totalTokens).toBe(onlyProse.totalTokens);
  });
});
