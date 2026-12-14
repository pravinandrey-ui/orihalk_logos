import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter, TEST_NOW } from '../../test/factories';
import { buildSeriesOverview } from '../seriesOverview';

const seriesId = 'series-1';

function book(id: string, period: string, description: string, words: number) {
  return makeBook({
    id,
    title: id,
    seriesId,
    seriesPeriod: period,
    createdAt: TEST_NOW + Number(id.slice(-1)),
    chapters: [makeChapter({ content: 'слово '.repeat(words) })],
    entities: {
      characters: [
        { id: `${id}-c`, name: 'Громов', description, status: 'active' },
      ],
      locations: [],
      items: [],
      plotLines: [],
    },
  });
}

describe('buildSeriesOverview', () => {
  it('собирает тома по порядку и считает итоги', () => {
    const overview = buildSeriesOverview(
      [book('b2', '2027–2031', 'Второй', 20), book('b1', '2026–2027', 'Первый', 10)],
      seriesId
    );
    expect(overview.volumes.map(volume => volume.book.id)).toEqual(['b1', 'b2']);
    expect(overview.totalChapters).toBe(2);
    expect(overview.totalWritten).toBe(2);
    expect(overview.totalWords).toBe(30);
    expect(overview.bible.conflicts.length).toBeGreaterThan(0);
  });

  it('не смешивает книги другой серии', () => {
    const other = makeBook({ id: 'other', seriesId: 'other-series' });
    expect(buildSeriesOverview([book('b1', '2026', 'Первый', 1), other], seriesId).volumes).toHaveLength(1);
  });
});
