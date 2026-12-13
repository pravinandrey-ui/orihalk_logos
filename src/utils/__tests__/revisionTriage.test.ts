import { describe, expect, it } from 'vitest';
import { emptyRevisionBrief } from '../../types/revision';
import {
  defaultPatchSelection,
  defaultTriageSelection,
  filterBriefToDefaultTriage,
  triageRevisionBrief,
  triageRevisionPatches,
  triageSummary,
} from '../revisionTriage';

describe('триаж замечаний', () => {
  it('факт и непрерывность — P0, ясность — P1, стиль — P2, вкус — P3', () => {
    const remarks = triageRevisionBrief({
      ...emptyRevisionBrief(),
      continuityIssues: ['[critical] На второй странице написано обратное'],
      planGaps: ['Героиня не получает копию входа, хотя план этого требует'],
      weaknesses: ['Переход между сценами неясен', 'Темп провисает во второй трети'],
      suggestions: ['Усилить атмосферу коридора сравнением'],
      betaPoints: ['Местами хочется больше деталей'],
    });

    expect(remarks.map(remark => remark.impact)).toEqual(['P0', 'P1', 'P1', 'P2', 'P3', 'P2']);
    expect(remarks[0].confidence).toBe('high');
    expect(remarks[0].why).toContain('факт');
  });

  it('по умолчанию выбираются только P0/P1', () => {
    const remarks = triageRevisionBrief({
      ...emptyRevisionBrief(),
      weaknesses: ['Пропал документ из рук героини', 'Темп провисает'],
      suggestions: ['Добавить красивое сравнение'],
    });

    const selected = defaultTriageSelection(remarks);
    expect(selected).toEqual(['weaknesses:0']);
    expect(triageSummary(remarks)).toEqual({ P0: 1, P1: 0, P2: 1, P3: 1 });
  });

  it('догадка не становится P0: «возможно» понижает уверенность', () => {
    const [remark] = triageRevisionBrief({
      ...emptyRevisionBrief(),
      weaknesses: ['Возможно, переход между сценами неясен'],
    });
    expect(remark.impact).toBe('P1');
    expect(remark.confidence).toBe('low');
  });

  it('дата в строке непрерывности без severity поднимает до P0', () => {
    const [remark] = triageRevisionBrief({
      ...emptyRevisionBrief(),
      continuityIssues: ['Дата встречи не совпадает с главой 3'],
    });
    expect(remark.impact).toBe('P0');
    expect(remark.group).toBe('continuityIssues');
  });

  it('critical-непрерывность не роняется в P2 из-за слова «описан»', () => {
    const [remark] = triageRevisionBrief({
      ...emptyRevisionBrief(),
      continuityIssues: ['[critical] В главе 2 герой ранен, но описан здоровым'],
    });
    expect(remark.impact).toBe('P0');
  });

  it('план-дыра не роняется в стиль из-за слова «темп»', () => {
    const [remark] = triageRevisionBrief({
      ...emptyRevisionBrief(),
      planGaps: ['Темп сцены не соответствует плану: событие должно было случиться'],
    });
    expect(remark.impact).toBe('P1');
  });
});

describe('фильтр брифа для режима 20/80', () => {
  it('оставляет P0/P1 и убирает косметические P2/P3', () => {
    const filtered = filterBriefToDefaultTriage({
      ...emptyRevisionBrief(),
      continuityIssues: ['[critical] Факт сломан', '[info] Мелочь'],
      planGaps: ['Героиня не получила копию входа'],
      weaknesses: ['Переход неясен', 'Темп провисает'],
      suggestions: ['Усилить атмосферу сравнением'],
      betaPoints: ['Местами хочется больше деталей'],
    });

    expect(filtered.continuityIssues).toEqual(['[critical] Факт сломан']);
    expect(filtered.planGaps).toHaveLength(1);
    expect(filtered.weaknesses).toEqual(['Переход неясен']);
    expect(filtered.suggestions).toEqual([]);
    expect(filtered.betaPoints).toEqual([]);
  });
});

describe('триаж патчей', () => {
  it('патч с причиной про факт — P0/P1, косметический — P2', () => {
    const triaged = triageRevisionPatches([
      {
        find: 'на втором листе было сказано',
        replace: 'на втором листе было написано',
        reason: 'Исправлена фактическая ошибка: лист содержит другую формулировку',
      },
      {
        find: 'Он шёл быстро',
        replace: 'Он шёл стремительно',
        reason: 'Красивее звучит',
      },
    ]);

    expect(triaged[0].impact).toBe('P1');
    expect(triaged[1].impact).toBe('P3');
  });

  it('без причины патч не выдаёт себя за обязательный', () => {
    const [triaged] = triageRevisionPatches([{ find: 'Он молчал', replace: 'Он не ответил' }]);
    expect(triaged.impact).toBe('P2');
    expect(triaged.confidence).toBe('medium');
    expect(triaged.why).toContain('причина не указана');
  });

  it('выбор по умолчанию — индексы P0/P1', () => {
    const triaged = triageRevisionPatches([
      { find: 'дата 12.03', replace: 'дата 13.03', reason: 'Факт: дата в каноне другая' },
      { find: 'Он улыбнулся', replace: 'Он усмехнулся', reason: 'Точнее по стилю' },
    ]);
    expect(defaultPatchSelection(triaged)).toEqual([0]);
  });
});
