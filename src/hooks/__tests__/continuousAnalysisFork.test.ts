import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { runAnalysisFork } from '../continuousAnalysisFork';
import { analysisStagesInApi } from '../../agents/runner/stageRunner';
import { useRunStore } from '../../stores/useRunStore';
import type { PipelineStage } from '../../types/pipeline';
import type { StageOutput, StageRunResult } from '../../agents/runner';
import type { StageRunMeta } from '../../types/analysis';

/**
 * Маршрут этапа в тестах: ключ провайдера не настроен, поэтому без этой подмены
 * `analysisStagesInApi` отбросил бы все этапы (у группы не было бы доступного
 * вызова). Сама маршрутизация проверяется отдельно, здесь важен только форк.
 */
vi.mock('../../utils/pipelineResolve', async importOriginal => {
  const actual = await importOriginal<typeof import('../../utils/pipelineResolve')>();
  return { ...actual, hasActiveApiKey: () => true };
});

/**
 * Этап для теста. `label` — человеческая подпись, и она равна `agentId`: журнал
 * прогона называет упавший этап именно подписью, поэтому проверка «предупреждение
 * называет этап» опирается на неё, а не на случайное имя.
 */
function stage(id: string, agentId: string, kind: PipelineStage['kind'], mode?: 'api' | 'external'): PipelineStage {
  return {
    id,
    agentId,
    kind,
    label: agentId,
    icon: 'star',
    enabled: true,
    mode,
    externalChatId: 'deepseek',
  };
}

const stagesInPipeline: PipelineStage[] = [
  stage('plan', 'outliner', 'plan'),
  stage('text', 'writer', 'prose'),
  stage('continuity', 'continuityChecker', 'analysis'),
  stage('beta', 'betaReader', 'analysis'),
  stage('critique', 'critic', 'analysis'),
  stage('editor', 'editor', 'revision'),
  stage('revision', 'reviser', 'revision'),
  stage('world', 'entityExtractor', 'world'),
];

const meta: StageRunMeta = { provider: 'deepseek', model: 'deepseek-chat', promptOverride: false, promptVersion: 1 };

/** Обычный результат этапа в обёртке прогона. */
function done(result: StageOutput): StageRunResult<StageOutput> {
  return { status: 'done', result, meta };
}

describe('analysisStagesInApi', () => {
  it('берёт только три встроенных аналитических этапа через API', () => {
    const picked = analysisStagesInApi(stagesInPipeline, 'pipeline');
    expect(picked.map(item => item.agentId)).toEqual(['continuityChecker', 'betaReader', 'critic']);
  });

  it('не берёт внешний этап и выключенный этап', () => {
    const stages = stagesInPipeline.map(item =>
      item.agentId === 'critic'
        ? { ...item, mode: 'external' as const }
        : item.agentId === 'betaReader'
          ? { ...item, enabled: false }
          : item
    );
    expect(analysisStagesInApi(stages, 'pipeline').map(item => item.agentId)).toEqual([
      'continuityChecker',
    ]);
  });

  it('при канале прогона «внешний чат» не параллелит ничего', () => {
    expect(analysisStagesInApi(stagesInPipeline, 'external')).toEqual([]);
  });

  it('при канале прогона «API» берёт все три, даже если этапы помечены внешними', () => {
    const stages = stagesInPipeline.map(item =>
      item.kind === 'analysis' ? { ...item, mode: 'external' as const } : item
    );
    expect(analysisStagesInApi(stages, 'api')).toHaveLength(3);
  });
});

describe('runAnalysisFork', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const forkStages = analysisStagesInApi(stagesInPipeline, 'pipeline');

  it('возвращает замечания в порядке этапов, а не в порядке ответа', async () => {
    const delays: Record<string, number> = {
      continuityChecker: 30,
      betaReader: 5,
      critic: 15,
    };
    const outcome = await runAnalysisFork({
      chapterNumber: 1,
      stages: forkStages,
      setStep: () => {},
      stopRef: { current: false },
      runStageDirect: async (stage): Promise<StageRunResult<StageOutput>> => {
        await new Promise(resolve => setTimeout(resolve, delays[stage.agentId] ?? 0));
        return done({ kind: 'analysis', text: `ответ ${stage.agentId}` });
      },
    });

    expect(outcome.results.map(result => result.agentId)).toEqual([
      'continuityChecker',
      'betaReader',
      'critic',
    ]);
    expect(outcome.needsExternal).toEqual([]);
  });

  /**
   * Сбой этапа — видимый факт прогона, а не тихая деградация брифа.
   *
   * Остальные замечания нужны ревизии, поэтому прогон не рвётся и на паузу не
   * встаёт; но и молчать нельзя: без предупреждения автор видел ревизию «без
   * замечаний», не зная, что критик не отработал.
   */
  it('падение одного этапа не рвёт остальные, но видно в журнале', async () => {
    useRunStore.getState().resetRun();
    const outcome = await runAnalysisFork({
      chapterNumber: 1,
      stages: forkStages,
      setStep: () => {},
      stopRef: { current: false },
      runStageDirect: async (stage): Promise<StageRunResult<StageOutput>> => {
        if (stage.agentId === 'betaReader') throw new Error('провайдер недоступен');
        return done({ kind: 'analysis', text: 'замечание' });
      },
    });

    expect(outcome.results.map(result => result.agentId)).toEqual(['continuityChecker', 'critic']);
    // Упавший этап назван, и он не считается «выполненным по внешнему каналу».
    expect(outcome.failed.map(stage => stage.agentId)).toEqual(['betaReader']);
    expect(outcome.needsExternal).toEqual([]);
    // Событие-предупреждение уже в журнале — и в счётчике «Предупреждения · N».
    const warning = useRunStore
      .getState()
      .events.find(event => event.kind === 'warning' && event.text.includes('betaReader'));
    expect(warning?.chapterNumber).toBe(1);
  });

  it('этап, которому нужен ручной чат, выходит из группы без паузы', async () => {
    const steps: string[] = [];
    const outcome = await runAnalysisFork({
      chapterNumber: 1,
      stages: forkStages,
      setStep: stage => steps.push(stage.agentId),
      stopRef: { current: false },
      // Пауза внутри `Promise.all` подвесила бы группу: такой этап возвращается
      // вызывающему и встаёт обычной последовательной паузой.
      runStageDirect: async (stage): Promise<StageRunResult<StageOutput>> =>
        stage.agentId === 'betaReader'
          ? {
              status: 'needsExternal',
              prompt: 'промпт',
              agentName: 'Бета-читатель',
              agentId: stage.agentId,
              responseFormat: 'text',
              reason: 'manual',
            }
          : done({ kind: 'analysis', text: 'замечание' }),
    });

    expect(steps).toEqual(['continuityChecker', 'betaReader', 'critic']);
    expect(outcome.needsExternal.map(item => item.agentId)).toEqual(['betaReader']);
    expect(outcome.results.map(result => result.agentId)).toEqual(['continuityChecker', 'critic']);
  });

  it('пропущенный результат (остановка прогона) — не ошибка', async () => {
    const outcome = await runAnalysisFork({
      chapterNumber: 1,
      stages: forkStages,
      setStep: () => {},
      stopRef: { current: true },
      runStageDirect: async () => done({ kind: 'analysis', text: 'замечание' }),
    });

    expect(outcome.results).toEqual([]);
    expect(outcome.needsExternal).toEqual([]);
  });
});
