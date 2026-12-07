import { describe, expect, it } from 'vitest';
import { ADHOC_STAGE_PREFIX, buildAdHocStage, isAdHocStage } from '../adHocStage';
import type { PipelineStage } from '../../types/pipeline';

describe('синтетический этап для агента вне пайплайна', () => {
  it('строит внешний этап с префиксом в id', () => {
    const stage = buildAdHocStage({ agentId: 'critic', label: 'Критик' });
    expect(stage.id).toBe(`${ADHOC_STAGE_PREFIX}critic`);
    expect(stage.agentId).toBe('critic');
    expect(stage.mode).toBe('external');
    expect(stage.externalChatId).toBeTruthy();
    expect(stage.icon).toBeTruthy();
    expect(isAdHocStage(stage)).toBe(true);
  });

  it('свой агент получает безопасный тип «анализ»', () => {
    const stage = buildAdHocStage({ agentId: 'my-agent', label: 'Мой агент' });
    expect(stage.kind).toBe('analysis');
  });

  it('явный тип важнее контракта агента', () => {
    const stage = buildAdHocStage({ agentId: 'critic', label: 'Критик', kind: 'plan' });
    expect(stage.kind).toBe('plan');
  });

  it('канал чата можно задать явно', () => {
    const stage = buildAdHocStage({
      agentId: 'critic',
      label: 'Критик',
      externalChatId: 'chat-x',
    });
    expect(stage.externalChatId).toBe('chat-x');
  });

  it('этап из пайплайна не считается синтетическим', () => {
    expect(isAdHocStage(null)).toBe(false);
    expect(isAdHocStage(undefined)).toBe(false);
    expect(isAdHocStage({ id: 'stage-plan' } as PipelineStage)).toBe(false);
  });
});
