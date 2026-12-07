import { describe, it, expect, beforeEach } from 'vitest';
import { isServiceCall, mirrorCallToRun } from '../runCalls';
import { useRunStore } from '../../stores/useRunStore';
import type { ActiveRequestInfo } from '../../stores/useApiStatsStore';

/**
 * Лог вызовов прогона — **проекция** журнала API.
 *
 * Проверяем два инварианта шва: строка пишется только во время прогона (вне
 * прогона журнал API остаётся единственным местом записи) и служебность
 * определяется по имени агента, потому что id в запрос не едет.
 */

function activeRequest(overrides: Partial<ActiveRequestInfo> = {}): ActiveRequestInfo {
  const now = Date.now();
  return {
    id: 'req-1',
    agentName: 'Мастер прозы (Writer)',
    provider: 'deepseek',
    model: 'deepseek-chat',
    phase: 'done',
    phases: [],
    responseChars: 0,
    startedAt: now - 1500,
    isStreaming: false,
    streamFormat: 'text',
    abortController: new AbortController(),
    ...overrides,
  };
}

beforeEach(() => {
  useRunStore.getState().resetRun();
});

describe('mirrorCallToRun', () => {
  it('вне прогона ничего не пишет: журнал API — единственный факт', () => {
    mirrorCallToRun(activeRequest(), 'success', 1200);
    expect(useRunStore.getState().calls).toHaveLength(0);
  });

  it('во время прогона зеркалит закрытый вызов со статусом, токенами и моделью', () => {
    useRunStore.getState().beginRun([], 1000);

    mirrorCallToRun(activeRequest(), 'success', 1200);

    const rows = useRunStore.getState().calls;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'req-1',
      agentName: 'Мастер прозы (Writer)',
      provider: 'deepseek',
      model: 'deepseek-chat',
      totalTokens: 1200,
      status: 'success',
      service: false,
    });
    expect(rows[0]?.durationMs).toBeGreaterThan(0);
  });

  it('ошибка и отмена — тоже строки лога, а не пропуск', () => {
    useRunStore.getState().beginRun([], 1000);

    mirrorCallToRun(activeRequest({ id: 'req-2' }), 'error');
    mirrorCallToRun(activeRequest({ id: 'req-3' }), 'aborted');

    expect(useRunStore.getState().calls.map(row => row.status)).toEqual(['error', 'aborted']);
  });

  it('служебные агенты помечены по имени: их нет в составе этапов', () => {
    expect(isServiceCall('Паспорт главы')).toBe(true);
    expect(isServiceCall('  паспорт главы ')).toBe(true);
    expect(isServiceCall('Мастер прозы (Writer)')).toBe(false);

    useRunStore.getState().beginRun([], 1000);
    mirrorCallToRun(activeRequest({ agentName: 'Паспорт главы' }), 'success', 10);
    expect(useRunStore.getState().calls[0]?.service).toBe(true);
  });
});
