import { describe, expect, it } from 'vitest';
import type { PlotLine } from '../../types/entities';
import { makeBook, TEST_NOW } from '../../test/factories';
import { buildSeries, seriesContextFor } from '../../types/series';

function book(
  id: string,
  createdAt: number,
  lines: Array<{
    name: string;
    scope: 'book' | 'series';
    seriesArcId?: string;
    aliases?: string[];
    status?: PlotLine['status'];
  }>
) {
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
        status: line.status ?? 'in_progress',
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

describe('seriesContextFor: контекст тома без спойлеров будущего', () => {
  it('не показывает арку, которая появится только в следующем томе', () => {
    const books = [
      book('b1', TEST_NOW, [{ name: 'Локальная', scope: 'book' }]),
      book('b2', TEST_NOW + 1, [{ name: 'Будущая арка', scope: 'series' }]),
    ];

    expect(seriesContextFor(books, 's', 'b1')?.openSeriesArcs).toEqual([]);
  });

  it('не показывает арку, потерянную до текущего тома', () => {
    const books = [
      book('b1', TEST_NOW, [{ name: 'Потерянная', scope: 'series' }]),
      book('b2', TEST_NOW + 1, [{ name: 'Локальная', scope: 'book' }]),
    ];

    // У арки нет событий в томе 2 и дальше — это забота seriesContinuity,
    // а не «открытая сквозная линия» контекста второго тома.
    expect(seriesContextFor(books, 's', 'b2')?.openSeriesArcs).toEqual([]);
  });

  it('берёт статус на текущем томе, а не из будущей развязки', () => {
    const books = [
      book('b1', TEST_NOW, [{ name: 'Сквозная', scope: 'series' }]),
      book('b2', TEST_NOW + 1, [{ name: 'Сквозная', scope: 'series', status: 'resolved' }]),
    ];

    expect(seriesContextFor(books, 's', 'b1')?.openSeriesArcs).toEqual(['Сквозная']);
    expect(seriesContextFor(books, 's', 'b2')?.openSeriesArcs).toEqual([]);
  });

  it('показывает открытую арку, которая продолжается в будущем томе', () => {
    const books = [
      book('b1', TEST_NOW, [{ name: 'Сквозная', scope: 'series' }]),
      book('b2', TEST_NOW + 1, [{ name: 'Сквозная', scope: 'series' }]),
    ];

    expect(seriesContextFor(books, 's', 'b1')?.openSeriesArcs).toEqual(['Сквозная']);
  });

  it('не теряет арку с пропуском, если она вернётся позже', () => {
    const books = [
      book('b1', TEST_NOW, [{ name: 'Возвращается', scope: 'series' }]),
      book('b2', TEST_NOW + 1, [{ name: 'Локальная', scope: 'book' }]),
      book('b3', TEST_NOW + 2, [{ name: 'Возвращается', scope: 'series' }]),
    ];

    expect(seriesContextFor(books, 's', 'b2')?.openSeriesArcs).toEqual(['Возвращается']);
  });
});
