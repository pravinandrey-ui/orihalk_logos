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

  it('предупреждает уже на трёх одинаковых битах подряд', () => {
    const chapters = [
      chapter({ beat: 'discovery', uniqueAction: 'a' }),
      chapter({ beat: 'discovery', uniqueAction: 'b' }),
      chapter({ beat: 'discovery', uniqueAction: 'c' }),
    ];
    const repeated = chapterVarietyWarnings(chapters, 1).filter(w => w.kind === 'repeated-beat');
    expect(repeated).toHaveLength(1);
    expect(repeated[0].chapter).toBe(3);
    expect(repeated[0].message).toContain('3 глав подряд');
  });

  it('одна серия битов даёт одно предупреждение', () => {
    const chapters = Array.from({ length: 5 }, (_, index) =>
      chapter({ beat: 'discovery', uniqueAction: `a${index}` })
    );
    const repeated = chapterVarietyWarnings(chapters, 1).filter(w => w.kind === 'repeated-beat');
    expect(repeated).toHaveLength(1);
    expect(repeated[0].chapter).toBe(3);
  });

  it('два одинаковых бита подряд — не повтор', () => {
    const chapters = [
      chapter({ beat: 'trial', uniqueAction: 'a' }),
      chapter({ beat: 'trial', uniqueAction: 'b' }),
    ];
    expect(chapterVarietyWarnings(chapters, 1).some(w => w.kind === 'repeated-beat')).toBe(false);
  });

  it('ловит повтор уникального действия в томе', () => {
    const chapters = [
      chapter({ beat: 'discovery', uniqueAction: 'Вскрыл сейф' }),
      chapter({ beat: 'confrontation', uniqueAction: 'вызвал на разговор' }),
      chapter({ beat: 'trial', uniqueAction: 'вскрыл   сейф' }),
    ];
    const repeated = chapterVarietyWarnings(chapters, 1).filter(w => w.kind === 'repeated-unique');
    expect(repeated).toHaveLength(1);
    expect(repeated[0].chapter).toBe(3);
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
