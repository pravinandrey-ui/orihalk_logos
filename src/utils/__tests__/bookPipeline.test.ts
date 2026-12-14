import { describe, it, expect } from 'vitest';
import { getAdaptedAgentIds, hasBookPipelineChanges } from '../bookPipeline';
import { DEFAULT_PIPELINE, Pipeline, PipelineStage } from '../../types/pipeline';
import type { Book } from '../../types/book';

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

describe('getAdaptedAgentIds', () => {
  it('returns an empty set without a pipeline', () => {
    expect(getAdaptedAgentIds(null).size).toBe(0);
    expect(getAdaptedAgentIds(makeBook()).size).toBe(0);
  });

  it('collects only agents with a non-empty override', () => {
    const book = makeBook({
      pipeline: {
        id: 'book_pipeline',
        name: 'Пайплайн книги',
        stages: [
          makeStage({ id: 'plan', agentId: 'outliner', systemPromptOverride: 'X' }),
          makeStage({ id: 'text', agentId: 'writer', systemPromptOverride: '   ' }),
          makeStage({ id: 'world', agentId: 'entityExtractor' }),
          makeStage({ id: 'revise', agentId: 'reviser', systemPromptOverride: 'Y' }),
        ],
      },
    });

    const ids = getAdaptedAgentIds(book);
    expect(ids.has('outliner')).toBe(true);
    expect(ids.has('reviser')).toBe(true);
    expect(ids.has('writer')).toBe(false);
    expect(ids.has('entityExtractor')).toBe(false);
    expect(ids.size).toBe(2);
  });
});

describe('hasBookPipelineChanges', () => {
  const base: Pipeline = DEFAULT_PIPELINE;

  it('не теряет модель этапа, резерв или температуру при совпадении состава с пресетом', () => {
    const route = { provider: 'opencodeGo', model: 'deepseek-v4.1-flash' } as const;
    for (const override of [{ model: route }, { fallbackModel: route }, { temperature: 0 }]) {
      const stages = base.stages.map(stage => stage.id === 'text' ? { ...stage, ...override } : stage);
      expect(hasBookPipelineChanges(stages, base)).toBe(true);
    }
  });

  it('reports no change when wizard defaults match the preset', () => {
    const stages: PipelineStage[] = [
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', icon: 'plan' }),
      makeStage({ id: 'text', agentId: 'writer', kind: 'prose', icon: 'pen' }),
      makeStage({ id: 'critique', agentId: 'critic', kind: 'analysis', icon: 'star' }),
      makeStage({ id: 'revision', agentId: 'reviser', kind: 'revision', icon: 'wand' }),
      makeStage({ id: 'world', agentId: 'entityExtractor', kind: 'world', icon: 'globe' }),
    ];
    expect(hasBookPipelineChanges(stages, base)).toBe(false);
  });

  it('materializes when a stage mode changes', () => {
    const stages: PipelineStage[] = [
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', icon: 'plan', mode: 'external' }),
      makeStage({ id: 'text', agentId: 'writer', kind: 'prose', icon: 'pen' }),
      makeStage({ id: 'world', agentId: 'entityExtractor', kind: 'world', icon: 'globe' }),
    ];
    expect(hasBookPipelineChanges(stages, base)).toBe(true);
  });

  it('ignores the external chat for API stages but respects it otherwise', () => {
    const apiWithChat: PipelineStage[] = [
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', icon: 'plan', mode: 'api', externalChatId: 'kimi' }),
      makeStage({ id: 'text', agentId: 'writer', kind: 'prose', icon: 'pen' }),
      makeStage({ id: 'critique', agentId: 'critic', kind: 'analysis', icon: 'star' }),
      makeStage({ id: 'revision', agentId: 'reviser', kind: 'revision', icon: 'wand' }),
      makeStage({ id: 'world', agentId: 'entityExtractor', kind: 'world', icon: 'globe' }),
    ];
    expect(hasBookPipelineChanges(apiWithChat, base)).toBe(false);

    const externalChat: PipelineStage[] = [
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', icon: 'plan', mode: 'external', externalChatId: 'kimi' }),
      makeStage({ id: 'text', agentId: 'writer', kind: 'prose', icon: 'pen' }),
      makeStage({ id: 'world', agentId: 'entityExtractor', kind: 'world', icon: 'globe' }),
    ];
    expect(hasBookPipelineChanges(externalChat, base)).toBe(true);
  });

  it('materializes when a prompt override is present', () => {
    const stages: PipelineStage[] = [
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', icon: 'plan' }),
      makeStage({ id: 'text', agentId: 'writer', kind: 'prose', icon: 'pen', systemPromptOverride: 'АДАПТ' }),
      makeStage({ id: 'world', agentId: 'entityExtractor', kind: 'world', icon: 'globe' }),
    ];
    expect(hasBookPipelineChanges(stages, base)).toBe(true);
  });

  it('materializes for custom stages and reordered stages', () => {
    const custom: PipelineStage[] = [
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', icon: 'plan' }),
      makeStage({ id: 'custom:beta', agentId: 'betaReader', kind: 'analysis', icon: 'message' }),
    ];
    expect(hasBookPipelineChanges(custom, base)).toBe(true);

    const reordered: PipelineStage[] = [
      makeStage({ id: 'text', agentId: 'writer', kind: 'prose', icon: 'pen' }),
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', icon: 'plan' }),
      makeStage({ id: 'world', agentId: 'entityExtractor', kind: 'world', icon: 'globe' }),
    ];
    expect(hasBookPipelineChanges(reordered, base)).toBe(true);
  });

  it('materializes when a disabled preset stage is enabled', () => {
    const stages: PipelineStage[] = [
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', icon: 'plan' }),
      makeStage({ id: 'text', agentId: 'writer', kind: 'prose', icon: 'pen' }),
      makeStage({ id: 'world', agentId: 'entityExtractor', kind: 'world', icon: 'globe' }),
      makeStage({ id: 'critique', agentId: 'critic', kind: 'analysis', icon: 'star', enabled: true }),
    ];
    expect(hasBookPipelineChanges(stages, base)).toBe(true);
  });
});
