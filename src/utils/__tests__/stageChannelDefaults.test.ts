import { describe, expect, it, afterEach } from 'vitest';
import { normalizeStage, resolveAgentChannel } from '../pipelineResolve';
import { resolveDefaultStageChannel } from '../stageChannelDefaults';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { makeBook } from '../../test/factories';
import type { Pipeline, PipelineStage } from '../../types/pipeline';
import type { Book } from '../../types/book';

/**
 * Канал обращения — один источник дефолта (настройки) и один резолвер для ручных
 * агентов. «Молча в API» не ходит никто: этап без режима получает значение из
 * настроек, а служебный агент без своего этапа — тоже.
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

function makePipeline(stages: PipelineStage[]): Pipeline {
  return { id: 'p1', name: 'Пайплайн', stages };
}

function bookWith(stages: PipelineStage[]): Book {
  return makeBook({ pipeline: makePipeline(stages) });
}

const original = useSettingsStore.getState().defaultStageChannel;

afterEach(() => {
  useSettingsStore.setState({ defaultStageChannel: original });
});

describe('resolveDefaultStageChannel', () => {
  it('читает значение из настроек', () => {
    useSettingsStore.setState({ defaultStageChannel: 'api' });
    expect(resolveDefaultStageChannel()).toBe('api');

    useSettingsStore.setState({ defaultStageChannel: 'external' });
    expect(resolveDefaultStageChannel()).toBe('external');
  });
});

describe('normalizeStage — дефолт из настроек', () => {
  it('этап без режима получает канал по умолчанию', () => {
    useSettingsStore.setState({ defaultStageChannel: 'external' });
    expect(normalizeStage(makeStage({ id: 'no-mode' })).mode).toBe('external');

    useSettingsStore.setState({ defaultStageChannel: 'api' });
    expect(normalizeStage(makeStage({ id: 'no-mode' })).mode).toBe('api');
  });

  it('явный режим этапа не перетирается настройкой', () => {
    useSettingsStore.setState({ defaultStageChannel: 'api' });
    expect(normalizeStage(makeStage({ id: 'ext', mode: 'external' })).mode).toBe('external');

    useSettingsStore.setState({ defaultStageChannel: 'external' });
    expect(normalizeStage(makeStage({ id: 'api', mode: 'api' })).mode).toBe('api');
  });
});

describe('resolveAgentChannel', () => {
  it('у агента есть этап — решает канал этапа', () => {
    const book = bookWith([makeStage({ id: 'rev', agentId: 'reviser', mode: 'external' })]);
    expect(resolveAgentChannel(book, 'reviser')).toBe('external');
  });

  it('канал прогона важнее режима этапа', () => {
    const book = makeBook({
      pipeline: makePipeline([
        makeStage({ id: 'rev', agentId: 'reviser', kind: 'revision', mode: 'api' }),
      ]),
      generationConfig: {
        steps: ['plan'],
        targetChapterCount: 1,
        pauseBetweenChapters: false,
        channel: 'external',
      },
    });
    expect(resolveAgentChannel(book, 'reviser')).toBe('external');
  });

  it('служебный агент без своего этапа идёт по настройке', () => {
    useSettingsStore.setState({ defaultStageChannel: 'api' });
    expect(resolveAgentChannel(bookWith([]), 'entityExtractor')).toBe('api');

    useSettingsStore.setState({ defaultStageChannel: 'external' });
    expect(resolveAgentChannel(bookWith([]), 'entityExtractor')).toBe('external');
  });
});
