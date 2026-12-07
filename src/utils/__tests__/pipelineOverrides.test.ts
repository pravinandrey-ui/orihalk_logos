import { describe, it, expect, beforeEach } from 'vitest';
import { withPromptOverrides } from '../pipelineResolve';
import type { Pipeline } from '../../types/pipeline';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
});

const pipeline: Pipeline = {
  id: 'default',
  name: 'Базовый',
  stages: [
    { id: 'plan', agentId: 'outliner', kind: 'plan', label: 'План', icon: 'plan', enabled: true },
    { id: 'text', agentId: 'writer', kind: 'prose', label: 'Текст', icon: 'pen', enabled: true },
    {
      id: 'revise',
      agentId: 'reviser',
      kind: 'revision',
      label: 'Ревизия',
      icon: 'wand',
      enabled: true,
    },
  ],
};

describe('withPromptOverrides', () => {
  it('sets systemPromptOverride only for the matching agents', () => {
    const next = withPromptOverrides(pipeline, {
      writer: 'НОВЫЙ ПРОМПТ WRITER',
      reviser: 'НОВЫЙ ПРОМПТ REVISER',
    });

    expect(next.stages[0].systemPromptOverride).toBeUndefined();
    expect(next.stages[1].systemPromptOverride).toBe('НОВЫЙ ПРОМПТ WRITER');
    expect(next.stages[2].systemPromptOverride).toBe('НОВЫЙ ПРОМПТ REVISER');
  });

  it('does not touch the original pipeline and leaves unmatched stages as-is', () => {
    const next = withPromptOverrides(pipeline, { writer: 'X' });

    // Исходный объект не мутирован.
    expect(pipeline.stages[1].systemPromptOverride).toBeUndefined();
    // Поля этапов без override сохранены.
    expect(next.stages[0]).toEqual(pipeline.stages[0]);
    expect(next.id).toBe(pipeline.id);
  });

  it('keeps an empty override map as a no-op copy', () => {
    const next = withPromptOverrides(pipeline, {});
    expect(next.stages).toEqual(pipeline.stages);
  });
});
