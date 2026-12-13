import { DEFAULT_PIPELINE, type Pipeline, type PipelineStage } from '../../types/pipeline';
import { nextId } from './ids';

/** Этап в форме `PipelineStage`: по умолчанию — писатель в API-режиме. */
export function makeStage(overrides: Partial<PipelineStage> = {}): PipelineStage {
  return {
    id: nextId('stage'),
    agentId: 'writer',
    kind: 'prose',
    label: 'Текст',
    icon: 'pen',
    enabled: true,
    ...overrides,
  };
}

/**
 * Пайплайн: по умолчанию — клон `DEFAULT_PIPELINE` (тест идёт по реальному
 * порядку этапов, включая инвариант «Мир последний»), а не по выдуманному.
 */
export function makePipeline(overrides: Partial<Pipeline> = {}): Pipeline {
  return {
    ...DEFAULT_PIPELINE,
    id: nextId('pipeline'),
    stages: DEFAULT_PIPELINE.stages.map(stage => ({ ...stage })),
    ...overrides,
  };
}
