import { describe, it, expect } from 'vitest';
import { estimateRunTokens } from '../runEstimate';
import { estimateChapterTokens } from '../tokenEstimate';
import { makeBook, makeChapter } from '../../test/factories';
import type { ChapterWordRange } from '../../types/book';
import type { PipelineStage } from '../../types/pipeline';

/**
 * Оценка прогона — сумма по главам с накоплением контекста, без собственных
 * формул. Тест держит главное: цифра в диалоге запуска не занижает рост
 * контекста от предыдущих глав, ответы остаются линейными по объёму, а
 * бесплатные этапы честно уменьшают расход, а не показываются нулём без
 * объяснения.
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
  it('суммирует главы и учитывает рост контекста от предыдущих', () => {
    const perChapter = estimateChapterTokens(paidStages, book, range, true);
    const run = estimateRunTokens(paidStages, book, range, 3, true);

    expect(run.chapters).toBe(3);
    // Ответы от контекста не зависят — они остаются линейными.
    expect(run.outputTokens).toBe(perChapter.output * 3);
    // Вход растёт: каждая следующая глава видит предыдущие в хронике.
    expect(run.inputTokens).toBeGreaterThan(perChapter.input * 3);
    // Паспорт главы — служебный вызов; он входит в total, но не в этапы.
    expect(run.serviceTokens).toBeGreaterThan(0);
    expect(run.totalTokens).toBe(run.inputTokens + run.outputTokens + run.serviceTokens);
  });

  it('прибавка второй главы больше оценки одной главы из-за контекста', () => {
    const perChapter = estimateChapterTokens(paidStages, book, range, true);
    const single = estimateRunTokens(paidStages, book, range, 1, true);
    const pair = estimateRunTokens(paidStages, book, range, 2, true);

    // В книге пока одна глава, поэтому вторая получает её хронику целиком.
    expect(pair.inputTokens - single.inputTokens).toBeGreaterThan(perChapter.input);
  });

  it('один прогон из одной главы совпадает с оценкой на главу', () => {
    const perChapter = estimateChapterTokens(paidStages, book, range, true);
    const run = estimateRunTokens(paidStages, book, range, 1, true);

    expect(run.totalTokens).toBe(perChapter.total + run.serviceTokens);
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
    const run = estimateRunTokens(external, book, range, 4, false, 'external');

    expect(run.totalTokens).toBe(0);
    expect(run.serviceTokens).toBe(0);
    expect(run.freeStages).toBe(3);
    expect(run.chapters).toBe(4);
  });

  it('служебный запас не появляется, если все этапы внешние', () => {
    const external = paidStages.map(stage => ({ ...stage, mode: 'external' as const }));
    const explicit = estimateRunTokens(external, book, range, 2, true, 'external');
    expect(explicit.serviceTokens).toBe(0);
    expect(explicit.totalTokens).toBe(0);

    // «По пайплайну» с полностью внешним контуром — тот же результат: паспорт
    // главы не должен уходить в API за спиной free-пресета.
    const pipeline = estimateRunTokens(external, book, range, 2, true, 'pipeline');
    expect(pipeline.serviceTokens).toBe(0);
    expect(pipeline.totalTokens).toBe(0);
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
