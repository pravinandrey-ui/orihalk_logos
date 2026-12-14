import { describe, expect, it } from 'vitest';
import type { Book } from '../../types/book';
import type { PlotLine } from '../../types/entities';
import type { SeriesContext } from '../../types/series';
import { makeBook, makeChapter } from '../../test/factories/book';
import { buildFinalePlanUserPrompt, runFinalizer } from '../runner/finaleAgents';
import { buildFinalizerChatTask } from '../runner/metaChatTasks';

function plotLine(name: string, scope: PlotLine['scope']): PlotLine {
  return {
    id: `plot-${name}`,
    name,
    description: '',
    status: 'in_progress',
    importance: 'main',
    scope,
    canonFacts: [],
    details: '',
  };
}

function book(): Book {
  return makeBook({
    chapters: [makeChapter({ content: 'Глава с текстом.' })],
    generationConfig: { targetChapterCount: 2 } as Book['generationConfig'],
    entities: {
      characters: [],
      locations: [],
      items: [],
      plotLines: [plotLine('Локальная линия', 'book'), plotLine('Сквозная арка', 'series')],
    },
  });
}

const finalVolume: SeriesContext = {
  seriesId: 's',
  position: 2,
  total: 2,
  isFinalVolume: true,
  openSeriesArcs: ['Сквозная арка'],
};

const middleVolume: SeriesContext = {
  seriesId: 's',
  position: 1,
  total: 2,
  isFinalVolume: false,
  nextTitle: 'Том второй',
  openSeriesArcs: ['Сквозная арка'],
};

describe('финализатор: признак последнего тома серии', () => {
  it('в промпт последнего тома попадает финальный флаг из контекста серии', () => {
    const prompt = buildFinalePlanUserPrompt(book(), 'closed', 0, finalVolume);

    expect(prompt).toContain('[СЕРИЯ]');
    expect(prompt).toContain('последний том серии');
    expect(prompt).toContain('scope: series');
    expect(prompt).not.toContain('нефинальный том серии');
  });

  it('в нефинальном томе промпт запрещает закрывать сквозные арки', () => {
    const prompt = buildFinalePlanUserPrompt(book(), 'closed', 0, middleVolume);

    expect(prompt).toContain('нефинальный том серии');
    expect(prompt).toContain('не закрывай');
  });

  it('чат и API получают один и тот же промпт с контекстом серии', () => {
    const task = buildFinalizerChatTask(book(), 'closed', 0, finalVolume);

    expect(task.userPrompt).toBe(buildFinalePlanUserPrompt(book(), 'closed', 0, finalVolume));
    expect(task.userPrompt).toContain('последний том серии');
  });

  it('фолбэк финализатора в нефинальном томе не требует закрывать сквозную арку', async () => {
    const plan = await runFinalizer(book(), 'closed', 0, {
      channel: 'external',
      series: middleVolume,
    });
    const seriesThread = plan.threads.find(thread => thread.name === 'Сквозная арка');

    expect(seriesThread?.verdict).toBe('intentionally_open');
    expect(plan.completeness).toBe(0);
  });
});
