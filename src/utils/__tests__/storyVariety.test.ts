import { describe, expect, it } from 'vitest';
import { chapterVarietyWarnings } from '../storyVariety';
import type { SeriesChapterPlan } from '../bookSeries';

function chapter(overrides: Partial<SeriesChapterPlan>): SeriesChapterPlan {
  return { title: 'Глава', plan: 'План.', ...overrides };
}

describe('chapterVarietyWarnings', () => {
  it('находит повторяющийся бит', () => {
    const chapters = [
      chapter({ beat: 'discovery', uniqueAction: 'a' }),
      chapter({ beat: 'discovery', uniqueAction: 'b' }),
      chapter({ beat: 'discovery', uniqueAction: 'c' }),
      chapter({ beat: 'discovery', uniqueAction: 'd' }),
    ];
    expect(chapterVarietyWarnings(chapters, 1).some(w => w.kind === 'repeated-beat')).toBe(true);
  });

  it('требует beat и uniqueAction', () => {
    const warnings = chapterVarietyWarnings(
      [chapter({ plan: 'Подписал протокол.' }), chapter({ beat: 'trial', plan: 'Суд.' })],
      1
    );
    expect(warnings.some(w => w.kind === 'missing-beat')).toBe(true);
    expect(warnings.some(w => w.kind === 'missing-unique')).toBe(true);
  });

  it('ловит канцелярскую плотность', () => {
    const plan = 'подпись протокол архив реестр журнал папка бланк допуск фонд опись квитанция ';
    const chapters = Array.from({ length: 8 }, (_, i) =>
      chapter({ beat: `b${i}`, uniqueAction: `u${i}`, plan: plan.repeat(3) })
    );
    expect(chapterVarietyWarnings(chapters, 1).some(w => w.kind === 'keyword-density')).toBe(true);
  });

  it('не ругается на разнообразный план', () => {
    const chapters = [
      chapter({ beat: 'discovery', uniqueAction: 'нашёл дневник' }),
      chapter({ beat: 'confrontation', uniqueAction: 'вызвал на разговор' }),
    ];
    expect(chapterVarietyWarnings(chapters, 1)).toHaveLength(0);
  });
});
