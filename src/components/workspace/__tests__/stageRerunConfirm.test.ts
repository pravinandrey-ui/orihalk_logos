import { describe, expect, it } from 'vitest';
import type { PipelineStage } from '../../../types/pipeline';
import { stageRerunConfirm } from '../stageRerunConfirm';
import { chapterDoneHint, chapterDoneLabel, primaryStageLabel } from '../pipelineStageLabel';

function stage(kind: PipelineStage['kind'], label = 'Этап'): PipelineStage {
  const builtinByKind: Record<PipelineStage['kind'], string> = {
    plan: 'outliner',
    prose: 'writer',
    world: 'entityExtractor',
    analysis: 'critic',
    revision: 'reviser',
  };
  return { id: kind, agentId: builtinByKind[kind], kind, label, icon: 'pen', enabled: true };
}

describe('stageRerunConfirm', () => {
  it('невыполненный этап не спрашивает ничего', () => {
    expect(stageRerunConfirm(stage('plan'), { done: false })).toBeNull();
  });

  it('план и мир предупреждают о перезаписи', () => {
    const plan = stageRerunConfirm(stage('plan', 'План'), { done: true });
    expect(plan && plan !== 'info' && plan.description).toContain('План будет перезаписан');

    const world = stageRerunConfirm(stage('world', 'Мир'), { done: true });
    expect(world && world !== 'info' && world.description).toContain('Дифф применится повторно');
  });

  it('ревизия говорит про историю версий', () => {
    const decision = stageRerunConfirm(stage('revision', 'Ревизия'), { done: true });
    expect(decision && decision !== 'info' && decision.description).toContain('истории версий');
  });

  it('анализ — тост вместо диалога, проза — ничего', () => {
    expect(stageRerunConfirm(stage('analysis', 'Критика'), { done: true })).toBe('info');
    expect(stageRerunConfirm(stage('prose', 'Текст'), { done: true })).toBeNull();
  });

  it('свой агент подтверждается с его именем', () => {
    const decision = stageRerunConfirm(
      { ...stage('analysis'), agentId: 'my-agent', label: 'Мой агент' },
      { done: true }
    );
    expect(decision && decision !== 'info' && decision.title).toContain('Мой агент');
  });
});

describe('подписи строки действий', () => {
  it('статус «глава завершена» показывает счётчик', () => {
    expect(chapterDoneLabel(5, 5)).toBe('Глава завершена · 5 из 5');
  });

  it('пояснение говорит, как перезапустить этап', () => {
    expect(chapterDoneHint()).toContain('выберите его');
  });

  it('главная подпись называет текущий этап', () => {
    expect(primaryStageLabel(null, true)).toBe('Написать заново');
    expect(
      primaryStageLabel(
        {
          id: 'world',
          label: 'Мир',
          icon: stage('world').icon as never,
          kind: 'world',
          channel: 'api',
          done: false,
          agentName: 'Хранитель мира',
        },
        true
      )
    ).toBe('Запустить «Мир»');
  });
});
