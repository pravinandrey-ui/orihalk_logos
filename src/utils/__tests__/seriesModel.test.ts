import { describe, expect, it } from 'vitest';
import { makeBook, TEST_NOW } from '../../test/factories';
import { buildSeries } from '../../types/series';

function book(id: string, createdAt: number, lines: Array<{ name: string; scope: 'book' | 'series'; seriesArcId?: string; aliases?: string[] }>) {
  return makeBook({
    id,
    title: id,
    seriesId: 's',
    createdAt,
    entities: {
      characters: [],
      locations: [],
      items: [],
      plotLines: lines.map((line, index) => ({
        id: `${id}-p${index}`,
        name: line.name,
        description: '',
        status: 'in_progress',
        importance: 'main',
        scope: line.scope,
        ...(line.seriesArcId ? { seriesArcId: line.seriesArcId } : {}),
        ...(line.aliases ? { aliases: line.aliases } : {}),
      })),
    },
  });
}

describe('buildSeries: сквозные арки по стабильному id', () => {
  it('не теряет арку при переименовании', () => {
    const series = buildSeries(
      [
        book('b1', TEST_NOW, [{ name: 'Илья Громов', scope: 'series', seriesArcId: 'arc-ilya' }]),
        book('b2', TEST_NOW + 1, [{ name: 'Илья Викторович', scope: 'series', seriesArcId: 'arc-ilya', aliases: ['Громов-младший'] }]),
      ],
      's'
    );
    expect(series.arcs).toHaveLength(1);
    expect(series.arcs[0].id).toBe('arc-ilya');
    expect(series.arcs[0].volumeCount).toBe(2);
    expect(series.arcs[0].aliases).toContain('Громов-младший');
  });
});
