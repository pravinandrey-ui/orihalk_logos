import { describe, it, expect, beforeEach } from 'vitest';
import { useRunStore, RUN_CALL_LIMIT } from '../useRunStore';
import { createRunTimeline } from '../../hooks/continuousRunTimeline';
import type { PipelineStage } from '../../types/pipeline';

const stages = [
  { id: 'plan', label: 'План', agentId: 'outliner', kind: 'plan', enabled: true },
  { id: 'text', label: 'Текст', agentId: 'writer', kind: 'prose', enabled: true },
] as unknown as PipelineStage[];

beforeEach(() => {
  useRunStore.getState().resetRun();
});

describe('useRunStore', () => {
  it('старт прогона поднимает флаг, таймлайн и время начала', () => {
    const timeline = createRunTimeline({ startNumber: 1, chaptersToGenerate: 2, stages });
    useRunStore.getState().beginRun(timeline, 1000);

    const state = useRunStore.getState();
    expect(state.isRunning).toBe(true);
    expect(state.startedAt).toBe(1000);
    expect(state.timeline).toHaveLength(2);
    expect(state.progress).toBeNull();
  });

  it('прогресс обновляется функцией от прошлого состояния', () => {
    const progress = {
      chapterNumber: 1,
      chapterIndex: 1,
      step: null,
      stepLabel: null,
      stepIndex: 0,
      stepTotal: 2,
      completedChapters: 0,
      totalChapters: 2,
      channel: 'pipeline' as const,
      timeline: [],
      startedAt: 1000,
    };
    useRunStore.getState().setProgress(progress);
    useRunStore.getState().setProgress(previous => ({
      ...(previous as typeof progress),
      completedChapters: 1,
    }));
    expect(useRunStore.getState().progress?.completedChapters).toBe(1);
  });

  it('завершение прогона снимает флаг, но оставляет итоговый статус', () => {
    useRunStore.getState().beginRun([], 500);
    useRunStore.getState().setRunning(false);
    useRunStore.getState().setStatusMessage('Готово: обработано глав — 2.');

    const state = useRunStore.getState();
    expect(state.isRunning).toBe(false);
    expect(state.statusMessage).toBe('Готово: обработано глав — 2.');
  });

  it('«Стоп» помечает прогон останавливающимся, но не снимает isRunning', () => {
    useRunStore.getState().beginRun([], 500);
    useRunStore.getState().stopRun();

    const state = useRunStore.getState();
    // Прогон ещё досчитывает `finally` — закрыть его уже можно (`stopping`),
    // но второй запуск поверх живого цикла запрещён (`isRunning`).
    expect(state.stopping).toBe(true);
    expect(state.isRunning).toBe(true);
    expect(state.statusMessage).toBe('Останавливаюсь…');

    useRunStore.getState().setRunning(false);
    useRunStore.getState().setStopping(false);
    expect(useRunStore.getState().stopping).toBe(false);
  });

  it('лог вызовов копится в прогоне и обрезается по капу', () => {
    useRunStore.getState().beginRun([], 500);
    for (let i = 0; i < RUN_CALL_LIMIT + 5; i += 1) {
      useRunStore.getState().pushRunCall({
        id: `call-${i}`,
        at: i,
        agentName: 'Мастер прозы',
        provider: 'deepseek',
        model: 'deepseek-chat',
        durationMs: 100,
        totalTokens: 10,
        status: 'success',
        service: false,
      });
    }

    const calls = useRunStore.getState().calls;
    expect(calls).toHaveLength(RUN_CALL_LIMIT);
    // Старые строки уходят, свежие остаются: список читают сверху вниз.
    expect(calls[0]?.id).toBe(`call-5`);
    expect(calls[calls.length - 1]?.id).toBe(`call-${RUN_CALL_LIMIT + 4}`);
  });

  it('новый прогон и resetRun начинают лог вызовов с нуля', () => {
    useRunStore.getState().beginRun([], 500);
    useRunStore.getState().pushRunCall({
      id: 'call-1',
      at: 1,
      agentName: 'Мастер прозы',
      provider: 'deepseek',
      model: 'deepseek-chat',
      durationMs: 100,
      totalTokens: 10,
      status: 'success',
      service: false,
    });

    useRunStore.getState().beginRun([], 900);
    expect(useRunStore.getState().calls).toHaveLength(0);

    useRunStore.getState().pushRunCall({
      id: 'call-2',
      at: 2,
      agentName: 'Мастер прозы',
      provider: 'deepseek',
      model: 'deepseek-chat',
      durationMs: 100,
      totalTokens: 10,
      status: 'error',
      service: true,
    });
    useRunStore.getState().resetRun();
    expect(useRunStore.getState().calls).toHaveLength(0);
  });

  it('resetRun очищает всё, включая замечания и ошибку', () => {
    useRunStore.getState().beginRun([], 500);
    useRunStore.getState().setError('сбой');
    useRunStore.getState().setChapterInsights({ chapterNumber: 1, results: [] });
    useRunStore.getState().resetRun();

    const state = useRunStore.getState();
    expect(state).toMatchObject({
      isRunning: false,
      progress: null,
      timeline: [],
      startedAt: 0,
      statusMessage: null,
      error: null,
      chapterInsights: null,
    });
  });

  it('в персист не попадает: у стора нет метода persist', () => {
    expect('persist' in useRunStore).toBe(false);
  });
});
