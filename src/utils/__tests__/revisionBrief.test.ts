import { describe, it, expect } from 'vitest';
import {
  briefItemCount,
  briefSources,
  buildRevisionBriefFromAnalyses,
  buildRevisionBriefFromState,
  continuityPointsFromJson,
  firstThesis,
  parseContinuityPoints,
  resolveRevisionInput,
} from '../revisionBrief';
import { emptyRevisionBrief, isRevisionBriefEmpty } from '../../types/revision';
import type { CritiqueResult } from '../../types/agent';

function makeCritique(partial: Partial<CritiqueResult>): CritiqueResult {
  return {
    pacingScore: 6,
    dialogueScore: 6,
    emotionalImpactScore: 6,
    analysisSummary: 'Сводка',
    strengths: [],
    weaknesses: [],
    concreteSuggestions: [],
    ...partial,
  };
}

const criticJson = JSON.stringify({
  pacingScore: 6,
  styleScore: 7,
  engagementScore: 5,
  coherenceScore: 6,
  atmosphereScore: 7,
  dialogueScore: 5,
  weaknesses: ['Провисание темпа в середине'],
  concreteSuggestions: ['Сократить описание леса'],
  analysisSummary: 'Крепкая глава с провисом.',
});

const emptyBrief = emptyRevisionBrief();

describe('buildRevisionBriefFromAnalyses', () => {
  it('collects critic, beta and continuity into one brief', () => {
    const brief = buildRevisionBriefFromAnalyses([
      { agentId: 'critic', text: criticJson },
      { agentId: 'betaReader', text: '1. Хочется больше эмоций\n2. Диалоги живые' },
      {
        agentId: 'continuityChecker',
        text: JSON.stringify({
          hasIssues: true,
          score: 70,
          issues: [{ issue: 'Герой в двух местах', suggestion: 'Оставить в лесу' }],
          positiveHighlights: [],
        }),
      },
    ]);

    expect(brief.weaknesses).toContain('Провисание темпа в середине');
    expect(brief.suggestions).toContain('Сократить описание леса');
    expect(brief.betaPoints.length).toBe(2);
    expect(brief.continuityIssues[0]).toContain('Герой в двух местах');
    // Порядок чипов повторяет матрицу приоритетов: канон важнее драматургии.
    expect(briefSources(brief)).toEqual(['Непрерывность', 'Критик', 'Бета-читатель']);
    expect(briefItemCount(brief)).toBeGreaterThan(0);
  });

  it('does not leak continuity JSON into the critique section', () => {
    const brief = buildRevisionBriefFromAnalyses([
      {
        agentId: 'continuityChecker',
        text: JSON.stringify({ hasIssues: true, score: 40, issues: [], positiveHighlights: [] }),
      },
    ]);
    expect(brief.weaknesses).toEqual([]);
    expect(brief.suggestions).toEqual([]);
  });

  it('deduplicates identical points and ignores empty results', () => {
    const brief = buildRevisionBriefFromAnalyses([
      { agentId: 'critic', text: JSON.stringify({ pacingScore: 5, weaknesses: ['Слабая сцена'] }) },
      { agentId: 'critic', text: JSON.stringify({ pacingScore: 5, weaknesses: ['слабая сцена'] }) },
      { agentId: 'betaReader', text: '   ' },
    ]);
    expect(brief.weaknesses).toEqual(['Слабая сцена']);
  });

  /**
   * P1: похвала не дефект. Новый ответ беты несёт два блока, и в паспорт правок
   * едет только «Замечания» — иначе ревизия правит то, что читателю понравилось.
   */
  it('не тащит похвалу беты в паспорт правок', () => {
    const brief = buildRevisionBriefFromAnalyses([
      {
        agentId: 'betaReader',
        text: [
          '[ЭМОЦИОНАЛЬНАЯ КРИВАЯ ГЛАВЫ]',
          'Начало: любопытство.',
          'Середина: напряжение.',
          'Конец: тревога.',
          '[ЧТО РАБОТАЕТ]',
          '- Реплика у колодца держит сцену.',
          '[ЗАМЕЧАНИЯ]',
          '1. Середина провисает на описаниях шторма.',
        ].join('\n'),
      },
    ]);

    expect(brief.betaPoints).toEqual(['Середина провисает на описаниях шторма.']);
    expect(brief.betaPoints.join(' ')).not.toContain('держит сцену');
  });

  /** План-дыра критика — отдельная группа паспорта, а не «ещё одно слабое место». */
  it('кладёт planCompliance критика в planGaps', () => {
    const brief = buildRevisionBriefFromAnalyses([
      {
        agentId: 'critic',
        text: JSON.stringify({
          pacingScore: 7,
          weaknesses: ['Провисает середина'],
          concreteSuggestions: [],
          planCompliance: ['Герой не встретил сестру, как требовал план'],
        }),
      },
    ]);

    expect(brief.planGaps).toEqual(['Герой не встретил сестру, как требовал план']);
    expect(brief.weaknesses).toEqual(['Провисает середина']);
    expect(briefItemCount({ ...emptyBrief, ...brief })).toBe(2);
  });

  it('старый ответ критика без planCompliance читается как «не проверял»', () => {
    const brief = buildRevisionBriefFromAnalyses([
      { agentId: 'critic', text: JSON.stringify({ pacingScore: 7, weaknesses: ['Слабая сцена'] }) },
    ]);
    expect(brief.planGaps).toEqual([]);
  });

  it('treats a custom JSON agent as analysis without breaking', () => {
    const brief = buildRevisionBriefFromAnalyses([
      { agentId: 'customAgent', text: JSON.stringify({ issues: ['Логическая дыра'] }) },
    ]);
    expect(brief.continuityIssues).toContain('Логическая дыра');
  });
});

describe('buildRevisionBriefFromState', () => {
  it('mirrors the analysis path for the manual palette', () => {
    const brief = buildRevisionBriefFromState({
      critique: makeCritique({
        weaknesses: ['Мало конфликта'],
        concreteSuggestions: ['Добавить ставку'],
      }),
      beta: '1. Хочу продолжения',
      continuity: {
        hasIssues: true,
        score: 60,
        issues: [
          {
            severity: 'warning',
            issue: 'Меч в двух руках',
            explanation: 'предмет у двух персонажей',
            suggestion: 'Оставить у Арии',
          },
        ],
        positiveHighlights: [],
      },
    });
    expect(brief.weaknesses).toContain('Мало конфликта');
    expect(brief.suggestions).toContain('Добавить ставку');
    expect(brief.betaPoints).toContain('Хочу продолжения');
    expect(brief.continuityIssues[0]).toBe('Меч в двух руках');
    expect(isRevisionBriefEmpty(brief)).toBe(false);
  });

  it('returns an empty brief when nothing was run', () => {
    const brief = buildRevisionBriefFromState({});
    expect(isRevisionBriefEmpty(brief)).toBe(true);
  });
});

describe('resolveRevisionInput', () => {
  it('uses the last critic result for the quality gate and keeps all notes', () => {
    const { summary, critique } = resolveRevisionInput([
      { agentId: 'betaReader', text: '1. Больше деталей' },
      { agentId: 'critic', text: criticJson },
    ]);
    expect(critique?.pacingScore).toBe(6);
    expect(summary).toContain('Провисание темпа');
    expect(summary).toContain('Больше деталей');
  });

  it('yields no critique when the critic stage produced plain text', () => {
    const { critique, summary } = resolveRevisionInput([
      { agentId: 'critic', text: '1. Сцене не хватает конфликта' },
    ]);
    expect(critique).toBeNull();
    expect(summary).toContain('Сцене не хватает конфликта');
  });
});

describe('parseContinuityPoints', () => {
  it('превращает JSON-issues в читаемые пункты «что — как исправить»', () => {
    const text = JSON.stringify({
      hasIssues: true,
      score: 60,
      issues: [
        { issue: 'Герой в двух местах', suggestion: 'Оставить в лесу' },
        { issue: 'Пропал меч' },
      ],
      positiveHighlights: [],
    });

    expect(parseContinuityPoints(text)).toEqual([
      'Герой в двух местах — Оставить в лесу',
      'Пропал меч',
    ]);
  });

  it('свободный текст без JSON разбирает по пунктам, а не печатает целиком', () => {
    expect(parseContinuityPoints('1. Меч в двух руках\n2. Герой забыл имя')).toEqual([
      'Меч в двух руках',
      'Герой забыл имя',
    ]);
  });

  it('JSON без issues — это «замечаний нет», а не сырой текст ответа', () => {
    expect(
      parseContinuityPoints(
        JSON.stringify({ hasIssues: false, score: 90, issues: [], positiveHighlights: [] })
      )
    ).toEqual([]);
  });

  it('continuityPointsFromJson понимает и список строк', () => {
    expect(continuityPointsFromJson({ issues: ['Логическая дыра'] })).toEqual([
      'Логическая дыра',
    ]);
  });

  it('сохраняет severity, чтобы critical не выглядел как стиль', () => {
    expect(
      continuityPointsFromJson({
        issues: [{ severity: 'critical', issue: 'Герой ранен, но описан здоровым' }],
      })
    ).toEqual(['[critical] Герой ранен, но описан здоровым']);
  });
});

describe('firstThesis', () => {
  it('strips list markers and keeps a single line', () => {
    expect(firstThesis('\n1. Первый тезис\nвторой')).toBe('Первый тезис');
  });
});
