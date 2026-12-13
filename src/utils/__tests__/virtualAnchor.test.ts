import { describe, expect, it } from 'vitest';
import { computeAnchor, resolveAnchor } from '../virtualAnchor';

/**
 * Якорь прокрутки виртуализированного списка.
 *
 * Причина теста: `VirtualList` хранил измеренные высоты по номеру строки и
 * чистил их при смене состава. После разделения главы все строки падали на
 * оценку 96px, `scrollTop` оставался прежним числом — и текст «уезжал вверх».
 * Теперь якорь — ключ первой видимой строки и смещение внутри неё.
 */

const KEYS = ['глава-1', 'глава-2', 'глава-3', 'глава-4'];
/** Высоты разные: именно на них старая логика «плыло» сильнее всего. */
const OFFSETS = [0, 120, 420, 470];

describe('computeAnchor', () => {
  it('берёт первую видимую строку и смещение внутри неё', () => {
    expect(computeAnchor(KEYS, OFFSETS, 0)).toEqual({ key: 'глава-1', delta: 0 });
    expect(computeAnchor(KEYS, OFFSETS, 150)).toEqual({ key: 'глава-2', delta: 30 });
    expect(computeAnchor(KEYS, OFFSETS, 430)).toEqual({ key: 'глава-3', delta: 10 });
  });

  it('на границе строки выбирает следующую', () => {
    expect(computeAnchor(KEYS, OFFSETS, 120)).toEqual({ key: 'глава-2', delta: 0 });
  });

  it('за концом списка держится последней строки', () => {
    expect(computeAnchor(KEYS, OFFSETS, 5000)).toEqual({ key: 'глава-4', delta: 4530 });
  });

  it('пустой список якоря не даёт', () => {
    expect(computeAnchor([], [], 0)).toBeNull();
  });
});

describe('resolveAnchor', () => {
  it('возвращает прежнее место, когда строки над якорем изменили высоту', () => {
    const anchor = { key: 'глава-3', delta: 40 };
    // Первая глава разрезана: выше якоря стало больше строк и больше пикселей.
    const keys = ['глава-1', 'глава-1б', 'глава-2', 'глава-3', 'глава-4'];
    const offsets = [0, 120, 260, 560, 610];
    expect(resolveAnchor(anchor, keys, offsets)).toBe(600);
  });

  it('якорная строка остаётся на месте и после удаления соседей выше', () => {
    const anchor = { key: 'глава-3', delta: 10 };
    const keys = ['глава-1', 'глава-3', 'глава-4'];
    const offsets = [0, 100, 150];
    expect(resolveAnchor(anchor, keys, offsets)).toBe(110);
  });

  it('удалённая якорная строка не даёт цели: прокрутку не трогаем', () => {
    expect(resolveAnchor({ key: 'глава-2', delta: 5 }, ['глава-1', 'глава-3'], [0, 100])).toBeNull();
    expect(resolveAnchor(null, KEYS, OFFSETS)).toBeNull();
  });
});
