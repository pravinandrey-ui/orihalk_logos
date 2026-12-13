import { describe, expect, it } from 'vitest';
import { resolveRunDockState } from '../runDockState';

/**
 * Подпись полосы прогона: один ответ на «что сейчас».
 *
 * Ошибка не должна прятаться за нейтральным «Прогон остановлен»: именно по
 * полосе автор решает, открывать ли журнал. Пауза важнее прогресса, прогресс
 * важнее итога.
 */
describe('resolveRunDockState', () => {
  const idle = {
    pauseLabel: null,
    isRunning: false,
    isStopping: false,
    doneChapters: 2,
  };

  it('показывает текст ошибки тревожным тоном вместо нейтрального итога', () => {
    const state = resolveRunDockState({ ...idle, error: 'Провайдер вернул 500' });
    expect(state).toEqual({ label: 'Провайдер вернул 500', tone: 'danger' });
  });

  it('оставляет итог прогона, когда ошибки нет', () => {
    expect(resolveRunDockState(idle)).toEqual({
      label: 'Прогон остановлен · обработано глав: 2',
      tone: 'neutral',
    });
    expect(resolveRunDockState({ ...idle, statusMessage: 'Остановлено автором' })).toEqual({
      label: 'Остановлено автором',
      tone: 'neutral',
    });
  });

  it('ставит паузу выше прогресса и итога', () => {
    expect(
      resolveRunDockState({
        ...idle,
        isRunning: true,
        pauseLabel: 'Глава 1 готова',
        error: 'старая ошибка',
      })
    ).toEqual({ label: 'Глава 1 готова', tone: 'warning' });
  });

  it('во время прогона показывает главу и этап', () => {
    expect(
      resolveRunDockState({
        ...idle,
        isRunning: true,
        chapterIndex: 3,
        totalChapters: 8,
        stepLabel: 'Ревизия',
      })
    ).toEqual({ label: 'Прогон · глава 3/8 · Ревизия', tone: 'neutral' });
  });

  it('на остановке говорит «Останавливаюсь…», а не итог', () => {
    expect(resolveRunDockState({ ...idle, isRunning: true, isStopping: true })).toEqual({
      label: 'Останавливаюсь…',
      tone: 'neutral',
    });
  });
});
