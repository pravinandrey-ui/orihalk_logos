import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { RunNotesPanel } from '../RunNotesPanel';
import type { ChapterInsights } from '../../../stores/useRunStore';

/**
 * «Замечания» прогона печатают ответы analysis-агентов читаемым списком.
 *
 * Без jsdom (docs/TESTING.md §2): компонент без кликов и порталов, инварианты —
 * текстовые, поэтому проверяем разметку строкой через `renderToStaticMarkup`.
 */

function insights(results: ChapterInsights['results']): ChapterInsights {
  return { chapterNumber: 3, results };
}

describe('RunNotesPanel', () => {
  it('показывает дыры плана отдельным списком, а не теряет planCompliance', () => {
    const markup = renderToStaticMarkup(
      <RunNotesPanel
        revised={false}
        insights={insights([
          {
            agentId: 'critic',
            text: JSON.stringify({
              pacingScore: 7,
              dialogueScore: 6,
              emotionalImpactScore: 5,
              weaknesses: ['Провисает середина'],
              concreteSuggestions: [],
              planCompliance: ['Герой не встретил сестру, как требовал план'],
            }),
          },
        ])}
      />
    );

    expect(markup).toContain('data-testid="run-notes-plan-gaps"');
    expect(markup).toContain('Дыры плана');
    expect(markup).toContain('Герой не встретил сестру, как требовал план');
  });

  it('показывает подтверждённые симптомы прозы отдельной группой', () => {
    const markup = renderToStaticMarkup(
      <RunNotesPanel
        revised={false}
        insights={insights([
          {
            agentId: 'critic',
            text: JSON.stringify({
              pacingScore: 7,
              dialogueScore: 6,
              emotionalImpactScore: 5,
              weaknesses: [],
              concreteSuggestions: [],
              proseFindings: {
                opening: 'Абстрактное начало без героя',
                cliche: ['Как старый шрам'],
                ending: 'Финал держится на сравнении',
              },
            }),
          },
        ])}
      />
    );

    expect(markup).toContain('data-testid="run-notes-prose"');
    expect(markup).toContain('Открытие: Абстрактное начало без героя');
    expect(markup).toContain('Клише: Как старый шрам');
  });

  it('разбирает continuity JSON тем же парсером, что паспорт правок', () => {
    const markup = renderToStaticMarkup(
      <RunNotesPanel
        revised={false}
        insights={insights([
          {
            agentId: 'continuityChecker',
            text: JSON.stringify({
              hasIssues: true,
              score: 60,
              issues: [{ issue: 'Меч в двух руках', suggestion: 'Оставить у Арии' }],
              positiveHighlights: [],
            }),
          },
        ])}
      />
    );

    expect(markup).toContain('Меч в двух руках — Оставить у Арии');
    // Сырой JSON в карточку больше не попадает.
    expect(markup).not.toContain('hasIssues');
    expect(markup).not.toContain('positiveHighlights');
  });

  it('не печатает сырой JSON непрерывности, когда замечаний нет', () => {
    const markup = renderToStaticMarkup(
      <RunNotesPanel
        revised={false}
        insights={insights([
          {
            agentId: 'continuityChecker',
            text: JSON.stringify({
              hasIssues: false,
              score: 95,
              issues: [],
              positiveHighlights: [],
            }),
          },
        ])}
      />
    );

    expect(markup).not.toContain('data-testid="run-notes-continuity"');
    expect(markup).not.toContain('hasIssues');
  });
});
