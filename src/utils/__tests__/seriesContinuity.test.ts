import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter, TEST_NOW } from '../../test/factories';
import { seriesContinuityIssues } from '../seriesContinuity';

function volume(id: string, name: string, createdAt: number, plan: string) {
  return makeBook({
    id,
    title: id,
    seriesId: 's',
    createdAt,
    chapters: [makeChapter({ plan })],
    entities: {
      characters: [{ id: `${id}-c`, name, fullName: 'Виктор Алексеевич Громов', description: '', status: 'active' }],
      locations: [],
      items: [],
      plotLines: [],
    },
  });
}

describe('seriesContinuityIssues', () => {
  it('ловит дрейф короткого имени между томами', () => {
    const issues = seriesContinuityIssues([
      volume('b1', 'Виктор Громов', TEST_NOW, 'План.'),
      volume('b2', 'Виктор Алексеевич', TEST_NOW + 1, 'План.'),
    ]);
    expect(issues.some(issue => issue.kind === 'name-drift')).toBe(true);
  });

  it('ловит канцелярскую плотность, повторяющуюся в томах', () => {
    const dense = 'подпись протокол архив реестр журнал папка бланк допуск фонд опись квитанция '.repeat(3);
    const issues = seriesContinuityIssues([
      volume('b1', 'Виктор Громов', TEST_NOW, dense),
      volume('b2', 'Виктор Громов', TEST_NOW + 1, dense),
    ]);
    expect(issues.some(issue => issue.kind === 'cross-volume-cliche')).toBe(true);
  });
});
