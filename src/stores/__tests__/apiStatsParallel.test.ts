import { beforeEach, describe, expect, it } from 'vitest';
import {
  beginParallelRequestBatch,
  endParallelRequestBatch,
  useApiStatsStore,
} from '../useApiStatsStore';
import { stubWebStorage } from '../../test/helpers/storage';

/**
 * Параллельный анализ — один батч: новые запросы не должны обрывать соседей.
 * Вне батча прежняя защита от двойного ручного запуска сохраняется.
 */
describe('startRequest: параллельный батч', () => {
  beforeEach(() => {
    stubWebStorage();
    useApiStatsStore.setState({
      activeRequest: null,
      activeRequests: {},
      streamBuffer: '',
      history: [],
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
    });
  });

  it('не обрывает предыдущий запрос внутри батча и обрывает после него', () => {
    const first = useApiStatsStore
      .getState()
      .startRequest('Критик', 'openai', 'model', false, 'json');

    beginParallelRequestBatch();
    const second = useApiStatsStore
      .getState()
      .startRequest('Бета', 'openai', 'model', false, 'text');
    expect(first.controller.signal.aborted).toBe(false);
    endParallelRequestBatch();

    const third = useApiStatsStore
      .getState()
      .startRequest('Ревизия', 'openai', 'model', false, 'text');
    expect(second.controller.signal.aborted).toBe(true);
    expect(third.controller.signal.aborted).toBe(false);
  });

  it('закрывает параллельные запросы по своим id, а не по последнему слоту', () => {
    const first = useApiStatsStore
      .getState()
      .startRequest('Критик', 'openai', 'model-a', false, 'json');
    const second = useApiStatsStore
      .getState()
      .startRequest('Бета', 'openai', 'model-b', false, 'text');

    useApiStatsStore
      .getState()
      .finishRequest({ promptTokens: 2, completionTokens: 3, totalTokens: 5 }, 'ok', first.id);

    let state = useApiStatsStore.getState();
    expect(state.history[0]?.agentName).toBe('Критик');
    expect(state.history[0]?.model).toBe('model-a');
    expect(state.activeRequests[second.id]?.agentName).toBe('Бета');

    useApiStatsStore
      .getState()
      .finishRequest({ promptTokens: 4, completionTokens: 1, totalTokens: 5 }, 'ok', second.id);

    state = useApiStatsStore.getState();
    expect(state.history.slice(0, 2).map(record => record.agentName)).toEqual([
      'Бета',
      'Критик',
    ]);
    expect(state.activeRequests).toEqual({});
  });

  it('повторный failRequest после Stop не удваивает счётчики', () => {
    const request = useApiStatsStore
      .getState()
      .startRequest('Критик', 'openai', 'model', false, 'json');
    useApiStatsStore.getState().abortActiveRequest();
    useApiStatsStore.getState().failRequest('Запрос отменен пользователем', true, undefined, request.id);
    const state = useApiStatsStore.getState();
    expect(state.failedRequests).toBe(1);
    expect(state.totalRequests).toBe(1);
  });
});
