import { describe, expect, it } from 'vitest';
import {
  allCritiqueKeys,
  buildCritiquePause,
  critiqueItemKey,
  critiquePauseSummary,
  pickCritiqueBrief,
} from '../continuousCritiquePause';
import { buildRevisionSummary } from '../../types/revision';
import type { AnalysisResult } from '../../utils/revisionBrief';

/**
 * Пауза «замечания → ревизия»: замечания группируются по источнику, по умолчанию
 * отмечены все, а в ревизию уходит только выбранное. Раньше всё уходило молча.
 */

const RESULTS: AnalysisResult[] = [
  {
    agentId: 'critic',
    text: JSON.stringify({
      pacingScore: 6,
      dialogueScore: 7,
      emotionalImpactScore: 5,
      analysisSummary: 'Ровно, но без накала.',
      strengths: ['Живые диалоги'],
      weaknesses: ['Провисание в середине'],
      concreteSuggestions: ['Сократить сцену в таверне'],
    }),
  },
  { agentId: 'betaReader', text: '1. Хочется больше деталей быта\n2. Финал главы предсказуем' },
  {
    agentId: 'continuityChecker',
    text: JSON.stringify({ issues: [{ issue: 'Герой забыл про письмо', suggestion: 'Напомнить' }] }),
  },
];

describe('buildCritiquePause', () => {
  it('группирует замечания по источникам', () => {
    const pending = buildCritiquePause(3, RESULTS);

    expect(pending).not.toBeNull();
    expect(pending!.chapterNumber).toBe(3);
    expect(pending!.groups.map(group => group.source)).toEqual([
      'Критик',
      'Бета-читатель',
      'Непрерывность',
    ]);
    // Критик отдаёт слабые места и советы — «· 2».
    expect(pending!.groups[0].items).toHaveLength(2);
    expect(pending!.groups[1].items).toHaveLength(2);
    expect(pending!.groups[2].items).toHaveLength(1);
    expect(pending!.total).toBe(5);
  });

  it('один и тот же тезис в слабых местах и советах показывается один раз', () => {
    const pending = buildCritiquePause(1, [
      {
        agentId: 'critic',
        text: JSON.stringify({
          weaknesses: ['Провисание в середине'],
          concreteSuggestions: ['Провисание в середине'],
        }),
      },
    ])!;
    expect(pending.groups[0].items).toHaveLength(1);
    expect(pending.total).toBe(1);
  });

  it('без замечаний паузы нет', () => {
    expect(buildCritiquePause(1, [])).toBeNull();
  });

  it('по умолчанию отмечено всё', () => {
    const pending = buildCritiquePause(1, RESULTS)!;
    expect(allCritiqueKeys(pending)).toHaveLength(pending.total);
    const brief = pickCritiqueBrief(pending, allCritiqueKeys(pending));
    expect(brief.weaknesses).toEqual(['Провисание в середине']);
    expect(brief.suggestions).toEqual(['Сократить сцену в таверне']);
    expect(brief.betaPoints).toHaveLength(2);
    expect(brief.continuityIssues).toHaveLength(1);
  });

  it('снятый пункт в паспорт правок не попадает', () => {
    const pending = buildCritiquePause(1, RESULTS)!;
    // Снимаем совет Критика (второй пункт первой группы).
    const brief = pickCritiqueBrief(pending, [critiqueItemKey(0, 0)]);

    expect(brief.weaknesses).toEqual(['Провисание в середине']);
    expect(brief.suggestions).toEqual([]);
    expect(brief.betaPoints).toEqual([]);
    expect(buildRevisionSummary(brief)).not.toContain('Сократить сцену в таверне');
  });

  it('пустой выбор — ревизия без правок, а не падение', () => {
    const pending = buildCritiquePause(1, RESULTS)!;
    const brief = pickCritiqueBrief(pending, []);
    expect(buildRevisionSummary(brief)).toBe('');
  });

  /**
   * План-дыры — не пункт выбора. Раньше пауза строила бриф только из галочек,
   * поэтому `planCompliance` критика терялся ровно на этом пути: в ручном
   * запуске дыра уезжала в ревизию, а в непрерывном — исчезала молча.
   */
  it('невыполненный план уходит в паспорт правок без галочек', () => {
    const withPlan: AnalysisResult[] = [
      {
        agentId: 'critic',
        text: JSON.stringify({
          pacingScore: 6,
          dialogueScore: 7,
          emotionalImpactScore: 5,
          analysisSummary: 'Ровно.',
          strengths: [],
          weaknesses: ['Провисание в середине'],
          concreteSuggestions: [],
          planCompliance: ['Герой не встретил сестру, как требовал план'],
        }),
      },
    ];

    const pending = buildCritiquePause(2, withPlan)!;
    expect(pending.planGaps).toEqual(['Герой не встретил сестру, как требовал план']);

    // Сняты все галочки — дыра всё равно в паспорте.
    const brief = pickCritiqueBrief(pending, []);
    expect(brief.planGaps).toEqual(['Герой не встретил сестру, как требовал план']);
    expect(buildRevisionSummary(brief)).toContain('Герой не встретил сестру');
  });

  it('одна план-дыра без замечаний не открывает паузу: выбирать нечего', () => {
    const planOnly: AnalysisResult[] = [
      {
        agentId: 'critic',
        text: JSON.stringify({
          pacingScore: 7,
          dialogueScore: 7,
          emotionalImpactScore: 7,
          analysisSummary: 'Ровно.',
          strengths: [],
          weaknesses: [],
          concreteSuggestions: [],
          planCompliance: ['Не закрыта линия с письмом'],
        }),
      },
    ];

    // Паузы нет — бриф соберётся из результатов анализа целиком, дыра в нём будет.
    expect(buildCritiquePause(4, planOnly)).toBeNull();
  });

  it('подпись кнопки склоняет «замечание/замечания/замечаний»', () => {
    expect(critiquePauseSummary(1)).toBe('Передать 1 замечание');
    expect(critiquePauseSummary(3)).toBe('Передать 3 замечания');
    expect(critiquePauseSummary(5)).toBe('Передать 5 замечаний');
    expect(critiquePauseSummary(0)).toBe('Ревизия без правок');
  });
});
