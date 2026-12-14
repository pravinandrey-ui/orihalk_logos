import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChapterPlanEditor } from '../ChapterPlanEditor';
import { makeChapter } from '../../../test/factories';

/** Поля разнообразия из плана серии не должны теряться ни в карточке, ни в сводке. */
describe('ChapterPlanEditor: карточка сцены из плана серии', () => {
  it('показывает beat, уникальное действие и powerShift в сводке', () => {
    const chapter = makeChapter({
      number: 1,
      plan: 'План.',
      scenePlan: {
        beat: 'investigation',
        uniqueAction: 'нашёл дневник',
        powerShift: 'knowledge',
      },
    });

    const markup = renderToStaticMarkup(<ChapterPlanEditor chapter={chapter} />);

    expect(markup).toContain('data-testid="scene-plan-summary"');
    expect(markup).toContain('data-testid="scene-plan-summary-beat"');
    expect(markup).toContain('data-testid="scene-plan-summary-unique-action"');
    expect(markup).toContain('data-testid="scene-plan-summary-power-shift"');
    expect(markup).toContain('investigation');
    expect(markup).toContain('нашёл дневник');
    expect(markup).toContain('Знание');
  });
});
