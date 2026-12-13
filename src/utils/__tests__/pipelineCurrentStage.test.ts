import { describe, it, expect } from 'vitest';
import { resolveCurrentStageIndex, stageRequiresContent } from '../pipelineResolve';
import type { PipelineStage, PipelineStageKind } from '../../types/pipeline';

function stage(id: string, kind: PipelineStageKind = 'prose'): PipelineStage {
  return { id, agentId: id, kind, label: id, icon: 'pen', enabled: true };
}

const STAGES = [stage('plan', 'plan'), stage('text'), stage('world', 'world')];

describe('resolveCurrentStageIndex', () => {
  it('выбранный этап побеждает статусы', () => {
    expect(resolveCurrentStageIndex(STAGES, { plan: true, text: true }, 'world')).toBe(2);
  });

  it('без выбора — первый невыполненный', () => {
    expect(resolveCurrentStageIndex(STAGES, { plan: true }, null)).toBe(1);
    expect(resolveCurrentStageIndex(STAGES, {}, undefined)).toBe(0);
  });

  it('всё выполнено — текущего нет', () => {
    expect(resolveCurrentStageIndex(STAGES, { plan: true, text: true, world: true })).toBe(-1);
  });

  it('пустой пайплайн даёт -1', () => {
    expect(resolveCurrentStageIndex([], {}, null)).toBe(-1);
    expect(resolveCurrentStageIndex([], { plan: true }, 'world')).toBe(-1);
  });

  it('выбранный закрытый этап — его индекс', () => {
    expect(
      resolveCurrentStageIndex(STAGES, { plan: true, text: true, world: true }, 'plan')
    ).toBe(0);
  });

  it('неизвестный выбор игнорируется', () => {
    expect(resolveCurrentStageIndex(STAGES, { plan: true }, 'нет-такого')).toBe(1);
  });
});

describe('stageRequiresContent', () => {
  it('план и проза живут без текста главы', () => {
    expect(stageRequiresContent('plan')).toBe(false);
    expect(stageRequiresContent('prose')).toBe(false);
  });

  it('мир, анализ и ревизия требуют написанную главу', () => {
    expect(stageRequiresContent('world')).toBe(true);
    expect(stageRequiresContent('analysis')).toBe(true);
    expect(stageRequiresContent('revision')).toBe(true);
  });
});
