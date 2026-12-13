import { describe, expect, it } from 'vitest';
import {
  buildScenePlanBlock,
  isScenePlanReady,
  normalizeScenePlan,
  scenePlanFilled,
  validateScenePlan,
} from '../scenePlan';

const FULL = {
  goal: 'Получить копию входа.',
  obstacle: 'Страж не пускает.',
  turn: 'Печать оказывается подделкой.',
  decision: 'Он рвёт копию и идёт к Дорну.',
  cost: 'Теряет право вернуться в архив.',
  pov: 'Сомов.',
  place: 'Архив, ночь.',
  exit: 'Кто подделал печать?',
};

describe('карточка сцены', () => {
  it('нормализует, обрезает и убирает пустые поля', () => {
    const plan = normalizeScenePlan({ goal: '  Цель  ', obstacle: '   ', cost: 'Цена' });
    expect(plan).toEqual({ goal: 'Цель', cost: 'Цена' });
    expect(scenePlanFilled(plan)).toBe(2);
  });

  it('пустая карточка — P1, не P0', () => {
    expect(validateScenePlan(null)).toEqual([
      expect.objectContaining({ key: 'scene', severity: 'P1' }),
    ]);
  });

  it('без цели/препятствия/поворота/решения/цены — P0', () => {
    const issues = validateScenePlan({ goal: 'Цель' });
    expect(issues.filter(issue => issue.severity === 'P0').map(issue => issue.key)).toEqual([
      'obstacle',
      'turn',
      'decision',
      'cost',
    ]);
    expect(isScenePlanReady({ goal: 'Цель' })).toBe(false);
  });

  it('полная карточка готова, блок содержит поля', () => {
    const plan = normalizeScenePlan(FULL)!;
    expect(isScenePlanReady(plan)).toBe(true);
    const block = buildScenePlanBlock(plan);
    expect(block).toContain('[КАРТОЧКА СЦЕНЫ]');
    expect(block).toContain('Цель: Получить копию входа.');
    expect(block).toContain('Цена: Теряет право вернуться в архив.');
  });

  it('пустая карточка блока не даёт', () => {
    expect(buildScenePlanBlock(null)).toBe('');
    expect(buildScenePlanBlock({})).toBe('');
  });
});
