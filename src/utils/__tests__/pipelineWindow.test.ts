import { describe, it, expect } from 'vitest';
import { resolveStepWindow } from '../pipelineWindow';

const steps = ['plan', 'text', 'world', 'critique', 'revision'];

describe('resolveStepWindow', () => {
  it('показывает предыдущий, текущий и следующий шаги', () => {
    const window = resolveStepWindow(steps, 2);

    expect(window.visible.map(entry => entry.step)).toEqual(['text', 'world', 'critique']);
    expect(window.visible.map(entry => entry.index)).toEqual([1, 2, 3]);
  });

  it('на первом шаге показывает начало списка', () => {
    const window = resolveStepWindow(steps, 0);

    expect(window.visible.map(entry => entry.step)).toEqual(['plan', 'text']);
  });

  it('на последнем шаге показывает конец списка', () => {
    const window = resolveStepWindow(steps, steps.length - 1);

    expect(window.visible.map(entry => entry.step)).toEqual(['critique', 'revision']);
  });

  it('короткий пайплайн влезает целиком', () => {
    const window = resolveStepWindow(['plan', 'text'], 0);

    expect(window.visible.map(entry => entry.step)).toEqual(['plan', 'text']);
  });

  it('прижимает индекс вне диапазона к границам', () => {
    expect(resolveStepWindow(steps, 99).visible.map(entry => entry.step)).toEqual([
      'critique',
      'revision',
    ]);
    expect(resolveStepWindow(steps, -5).visible.map(entry => entry.step)).toEqual(['plan', 'text']);
  });

  it('радиус 0 оставляет только текущий шаг', () => {
    const window = resolveStepWindow(steps, 2, 0);

    expect(window.visible.map(entry => entry.step)).toEqual(['world']);
  });

  it('пустой список даёт пустое окно', () => {
    const window = resolveStepWindow([], 0);

    expect(window.visible).toEqual([]);
  });

  it('не отдаёт счётчиков скрытых шагов — их нет в контракте', () => {
    const window = resolveStepWindow(steps, 2);

    expect(Object.keys(window)).toEqual(['visible']);
  });
});
