import { describe, expect, it } from 'vitest';
import { buildSceneBoard } from '../sceneBoard';
import { makeBook, makeChapter } from '../../test/factories';

const READY = {
  goal: 'Цель.',
  obstacle: 'Препятствие.',
  turn: 'Поворот.',
  decision: 'Решение.',
  cost: 'Цена.',
};

describe('buildSceneBoard', () => {
  it('собирает главы, карточки и готовность', () => {
    const book = makeBook({
      chapters: [
        makeChapter({ number: 1, plan: 'План.', scenePlan: READY }),
        makeChapter({ number: 2, plan: 'План.', scenePlan: { goal: 'Цель.' } }),
        makeChapter({ number: 3, plan: 'План.', content: 'Текст.' }),
      ],
    });
    const board = buildSceneBoard(book);
    expect(board.total).toBe(3);
    expect(board.withScene).toBe(2);
    expect(board.ready).toBe(1);
    expect(board.writtenWithoutScene).toBe(1);
    expect(board.rows.map(row => row.chapterNumber)).toEqual([1, 2, 3]);
  });

  it('пустая книга и null не падают', () => {
    expect(buildSceneBoard(null)).toEqual({
      rows: [],
      total: 0,
      withScene: 0,
      ready: 0,
      writtenWithoutScene: 0,
    });
    expect(buildSceneBoard(makeBook({ chapters: [] })).total).toBe(0);
  });
});
