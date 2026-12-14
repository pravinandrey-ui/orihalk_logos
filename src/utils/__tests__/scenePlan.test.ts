import { describe, expect, it } from 'vitest';
import {
  buildScenePlanBlock,
  isScenePlanReady,
  normalizeScenePlan,
  parseScenePlanLines,
  scenePlanExtraFilled,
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

  it('нормализует beat, уникальное действие и powerShift с проверкой типа', () => {
    const plan = normalizeScenePlan({
      goal: 'Цель',
      beat: ' DISCOVERY ',
      uniqueAction: ' вскрыл   сейф ',
      powerShift: ' Knowledge ',
    });
    expect(plan).toEqual({
      goal: 'Цель',
      beat: 'discovery',
      uniqueAction: 'вскрыл сейф',
      powerShift: 'knowledge',
    });
    expect(scenePlanExtraFilled(plan)).toBe(3);
  });

  it('неизвестный бит и powerShift не попадают в карточку', () => {
    expect(
      normalizeScenePlan({ beat: 'unknown-beat', uniqueAction: '   ', powerShift: 'money' })
    ).toBeNull();
    expect(
      normalizeScenePlan({ goal: 'Цель', beat: 'trial', powerShift: 'money' })
    ).toEqual({ goal: 'Цель', beat: 'trial' });
  });

  it('блок промпта включает поля разнообразия', () => {
    const block = buildScenePlanBlock({
      beat: 'trial',
      uniqueAction: 'вызвал на суд',
      powerShift: 'trust',
    });
    expect(block).toContain('Тип сцены: trial');
    expect(block).toContain('Уникальное действие: вызвал на суд');
    expect(block).toContain('Что меняется: trust');
  });
});

describe('parseScenePlanLines', () => {
  it('достаёт карточку из текстового плана и отбрасывает неизвестный бит', () => {
    
    expect(parseScenePlanLines('7. КАРТОЧКА СЦЕНЫ\nТИП СЦЕНЫ: discovery\nУНИКАЛЬНОЕ ДЕЙСТВИЕ: прячет ключ\nСДВИГ: knowledge')).toEqual({
      beat: 'discovery', uniqueAction: 'прячет ключ', powerShift: 'knowledge',
    });
    expect(parseScenePlanLines('ТИП СЦЕНЫ: магия\nСДВИГ: власть')).toBeNull();
  });
});
