import { describe, expect, it } from 'vitest';
import { isWorldDiffStale, WORLD_TEXT_CHANGED_MESSAGE } from '../continuousWorldGuard';

describe('защита «Мира» от устаревшего диффа', () => {
  it('одинаковый текст — дифф актуален', () => {
    expect(isWorldDiffStale('Текст главы.', 'Текст главы.')).toBe(false);
  });

  it('правка автора во время вызова — дифф устарел', () => {
    expect(isWorldDiffStale('Текст главы.', 'Текст главы, исправленный автором.')).toBe(true);
    expect(WORLD_TEXT_CHANGED_MESSAGE).toContain('не применён');
  });
});
