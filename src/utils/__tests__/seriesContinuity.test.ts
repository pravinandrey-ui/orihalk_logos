import { describe, expect, it } from 'vitest';
import type { PlotLine } from '../../types/entities';
import { makeBook, makeChapter, TEST_NOW } from '../../test/factories';
import { seriesContinuityIssues } from '../seriesContinuity';

function volume(
  id: string,
  name: string,
  createdAt: number,
  plan: string,
  plotLines: PlotLine[] = []
) {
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
      plotLines,
    },
  });
}

function arc(
  name: string,
  status: PlotLine['status'],
  extra: Partial<PlotLine> = {}
): PlotLine {
  return {
    id: `arc-${name}`,
    name,
    description: '',
    status,
    importance: 'main',
    scope: 'series',
    ...extra,
  };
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

describe('seriesContinuityIssues: потерянная сквозная арка', () => {
  it('ловит открытую арку, исчезнувшую в следующем томе', () => {
    const issues = seriesContinuityIssues([
      volume('b1', 'Виктор Громов', TEST_NOW, 'План.', [arc('Пропавшая линия', 'in_progress')]),
      volume('b2', 'Виктор Громов', TEST_NOW + 1, 'План.'),
    ]);

    const orphan = issues.find(issue => issue.kind === 'orphan-series-arc');
    expect(orphan?.message).toContain('Пропавшая линия');
    expect(orphan?.volume).toBe(2);
  });

  it('не считает потерянной арку, закрытую перед исчезновением', () => {
    const issues = seriesContinuityIssues([
      volume('b1', 'Виктор Громов', TEST_NOW, 'План.', [arc('Закрытая линия', 'resolved')]),
      volume('b2', 'Виктор Громов', TEST_NOW + 1, 'План.'),
    ]);

    expect(issues.some(issue => issue.kind === 'orphan-series-arc')).toBe(false);
  });

  it('не считает потерянной арку, которая вернулась в позднем томе', () => {
    const issues = seriesContinuityIssues([
      volume('b1', 'Виктор Громов', TEST_NOW, 'План.', [arc('Живая линия', 'in_progress')]),
      volume('b2', 'Виктор Громов', TEST_NOW + 1, 'План.'),
      volume('b3', 'Виктор Громов', TEST_NOW + 2, 'План.', [arc('Живая линия', 'in_progress')]),
    ]);

    expect(issues.some(issue => issue.kind === 'orphan-series-arc')).toBe(false);
  });

  it('узнаёт арку по стабильному id после переименования', () => {
    const issues = seriesContinuityIssues([
      volume('b1', 'Виктор Громов', TEST_NOW, 'План.', [
        arc('Старое имя', 'in_progress', { seriesArcId: 'arc-stable' }),
      ]),
      volume('b2', 'Виктор Громов', TEST_NOW + 1, 'План.', [
        arc('Новое имя', 'resolved', { seriesArcId: 'arc-stable' }),
      ]),
    ]);

    expect(issues.some(issue => issue.kind === 'orphan-series-arc')).toBe(false);
  });
});
