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

  it('поддерживает поля контракта: время, документы, сущности, линии, обязательства, запреты', () => {
    const plan = normalizeScenePlan({
      ...FULL,
      time: 'ночь после закрытия',
      documents: ['пропуск в архив', 'письмо'],
      introduces: 'переплётчик Дорн',
      advances: 'тайна письма',
      resolves: '',
      mustAdvance: 'герой узнаёт о подделке',
      mustReveal: 'подпись принадлежит наставнику',
      forbidden: 'не называть заказчика',
    });
    expect(plan).toMatchObject({
      time: 'ночь после закрытия',
      documents: 'пропуск в архив, письмо',
      introduces: 'переплётчик Дорн',
      advances: 'тайна письма',
      mustAdvance: 'герой узнаёт о подделке',
      mustReveal: 'подпись принадлежит наставнику',
      forbidden: 'не называть заказчика',
    });
    expect(plan?.resolves).toBeUndefined();
    expect(isScenePlanReady(plan)).toBe(true);
    const block = buildScenePlanBlock(plan);
    expect(block).toContain('Время: ночь после закрытия');
    expect(block).toContain('Документы: пропуск в архив, письмо');
    expect(block).toContain('Запрещено: не называть заказчика');
  });

  it('обратная совместимость: старый план без новых полей валиден, JSON-сериализация сохраняет поля', () => {
    const oldPlan = normalizeScenePlan(FULL)!;
    expect(isScenePlanReady(oldPlan)).toBe(true);
    expect(validateScenePlan(oldPlan).every(issue => issue.severity !== 'P0')).toBe(true);
    const restored = normalizeScenePlan(
      JSON.parse(JSON.stringify({ ...oldPlan, time: 'утро', forbidden: 'без бумаг' }))
    );
    expect(restored).toEqual({ ...oldPlan, time: 'утро', forbidden: 'без бумаг' });
  });

  it('валидация предупреждает о времени, уникальном действии и сдвиге, не делая их P0', () => {
    const issues = validateScenePlan(FULL);
    expect(issues.find(issue => issue.key === 'time')?.severity).toBe('P2');
    expect(issues.find(issue => issue.key === 'uniqueAction')?.severity).toBe('P1');
    expect(issues.find(issue => issue.key === 'powerShift')?.severity).toBe('P2');
    expect(issues.filter(issue => issue.severity === 'P0')).toEqual([]);
  });
});

describe('parseScenePlanLines', () => {
  it('достаёт карточку из текстового плана и отбрасывает неизвестный бит', () => {
    
    expect(parseScenePlanLines('7. КАРТОЧКА СЦЕНЫ\nТИП СЦЕНЫ: discovery\nУНИКАЛЬНОЕ ДЕЙСТВИЕ: прячет ключ\nСДВИГ: knowledge')).toEqual({
      beat: 'discovery', uniqueAction: 'прячет ключ', powerShift: 'knowledge',
    });
    expect(parseScenePlanLines('ТИП СЦЕНЫ: магия\nСДВИГ: власть')).toBeNull();
  });

  it('разбирает новые строки контракта сцены', () => {
    const plan = parseScenePlanLines(
      [
        'ТИП СЦЕНЫ: confrontation',
        'УНИКАЛЬНОЕ ДЕЙСТВИЕ: приносит обломок печати',
        'СДВИГ: trust',
        'ВРЕМЯ: утро следующего дня',
        'ДОКУМЕНТЫ: письмо без адреса',
        'ВВОДИТ: переплётчик Дорн',
        'ДВИГАЕТ ЛИНИИ: тайна письма',
        'ЗАКРЫВАЕТ ЛИНИИ: печать 2112',
        'ОБЯЗАТЕЛЬНО ПРОДВИНУТЬ: герой получает отказ',
        'ОБЯЗАТЕЛЬНО РАСКРЫТЬ: инструмент принадлежит наставнику',
        'ЗАПРЕЩЕНО: не называть заказчика',
      ].join('\n')
    );
    expect(plan).toMatchObject({
      beat: 'confrontation',
      uniqueAction: 'приносит обломок печати',
      powerShift: 'trust',
      time: 'утро следующего дня',
      documents: 'письмо без адреса',
      introduces: 'переплётчик Дорн',
      advances: 'тайна письма',
      resolves: 'печать 2112',
      mustAdvance: 'герой получает отказ',
      mustReveal: 'инструмент принадлежит наставнику',
      forbidden: 'не называть заказчика',
    });
  });
});
