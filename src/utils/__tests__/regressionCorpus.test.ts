import { describe, expect, it } from 'vitest';
import { checkCanon } from '../canonGate';
import { buildProseQualityReport } from '../proseQuality';
import { chapterVarietyWarnings } from '../storyVariety';
import { makeBook } from '../../test/factories';
import type { SeriesChapterPlan } from '../bookSeries';

/**
 * Регрессионный корпус нейрослома.
 *
 * Каждый кейс — реальный дефект, который раньше проходил незамеченным. Если
 * детектор перестаёт его ловить, это регрессия качества: набор обязан падать.
 * Это基线 оценки G5 «оценка и дрейф», а не литературная критика.
 */

function book() {
  return makeBook({
    canon: { tense: 'past', lexicon: { ban: ['контент'] } },
    entities: {
      characters: [{ id: 'c1', name: 'Громов', description: 'Инженер.', status: 'active' }],
      locations: [{ id: 'l1', name: 'Бункер', description: 'Штаб.', status: 'active' }],
      items: [],
      plotLines: [],
    },
  });
}

describe('regression corpus: нейрослоп должен ловиться', () => {
  it('школа №147 без канона — institution-number', () => {
    const issues = checkCanon(
      'Он приложил служебную карточку школы № 147 к считывателю.',
      book()
    );
    expect(issues.some(issue => issue.code === 'institution-number')).toBe(true);
  });

  it('рубленый диалог — short-reply-run', () => {
    const report = buildProseQualityReport('— Идём.\n— Нет.\n— Идём.\n— Нет.\n— Идём.\n');
    expect(report.issues.some(issue => issue.kind === 'short-reply-run')).toBe(true);
  });

  it('канцелярская плотность — document-density', () => {
    const text =
      '— Подпишите. — Нет. — Подпишите. — Нет. '.repeat(8) +
      'подпись протокол папка бланк архив реестр допуск журнал опись фонд квитанция '.repeat(4);
    expect(buildProseQualityReport(text).issues.some(i => i.kind === 'document-density')).toBe(true);
  });

  it('план без битов и уникального действия — missing-beat/missing-unique', () => {
    const chapters: SeriesChapterPlan[] = [
      { title: 'Глава', plan: 'Подписал протокол.' },
      { title: 'Суд', plan: 'Суд.', beat: 'trial' },
    ];
    const warnings = chapterVarietyWarnings(chapters, 1);
    expect(warnings.some(w => w.kind === 'missing-beat')).toBe(true);
    expect(warnings.some(w => w.kind === 'missing-unique')).toBe(true);
  });

  it('повторяющийся бит — repeated-beat', () => {
    const chapters: SeriesChapterPlan[] = [
      { title: '1', plan: '', beat: 'discovery', uniqueAction: 'a' },
      { title: '2', plan: '', beat: 'discovery', uniqueAction: 'b' },
      { title: '3', plan: '', beat: 'discovery', uniqueAction: 'c' },
      { title: '4', plan: '', beat: 'discovery', uniqueAction: 'd' },
    ];
    expect(chapterVarietyWarnings(chapters, 1).some(w => w.kind === 'repeated-beat')).toBe(true);
  });
});
