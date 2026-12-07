import { describe, it, expect } from 'vitest';
import { etaCaption, estimateRemainingMs, formatEta, medianDuration } from '../runEta';

describe('runEta', () => {
  it('медиана устойчива к одному медленному этапу', () => {
    expect(medianDuration([60_000, 62_000, 600_000])).toBe(62_000);
    expect(medianDuration([1, 2, 3, 4])).toBe(3);
    expect(medianDuration([])).toBeNull();
    expect(medianDuration([0, -5])).toBeNull();
  });

  it('без измерений оценки нет — а не ноль', () => {
    const result = estimateRemainingMs({ durations: [], remainingChapters: 5, stepTotal: 4 });

    expect(result.ms).toBeNull();
    expect(result.sampleCount).toBe(0);
    expect(formatEta(result.ms)).toBeNull();
    expect(etaCaption(result.sampleCount)).toBeNull();
  });

  it('остаток считается по медиане и числу оставшихся этапов', () => {
    const result = estimateRemainingMs({
      durations: [60_000, 60_000, 60_000],
      remainingChapters: 3,
      stepTotal: 4,
      doneSteps: 1,
    });

    // 3 главы × 4 этапа − 1 пройденный = 11 этапов по минуте.
    expect(result.ms).toBe(11 * 60_000);
    expect(result.sampleCount).toBe(3);
  });

  it('чем больше пройдено, тем меньше остаток', () => {
    const base = { durations: [30_000], remainingChapters: 4, stepTotal: 5 };
    const early = estimateRemainingMs({ ...base, doneSteps: 1 }).ms ?? 0;
    const late = estimateRemainingMs({ ...base, doneSteps: 4 }).ms ?? 0;

    expect(late).toBeLessThan(early);
  });

  it('финальная глава без остатка — ноль, а не «нет данных»', () => {
    const result = estimateRemainingMs({
      durations: [30_000],
      remainingChapters: 0,
      stepTotal: 5,
    });

    expect(result.ms).toBe(0);
  });

  it('подписи честные: «<1 мин», минуты, часы', () => {
    expect(formatEta(30_000)).toBe('<1 мин');
    expect(formatEta(18 * 60_000)).toBe('~18 мин');
    expect(formatEta(65 * 60_000)).toBe('~1 ч 05 мин');
    expect(formatEta(null)).toBeNull();
  });

  it('подпись «оценка по N этапам» обязательна при наличии данных', () => {
    expect(etaCaption(4)).toBe('оценка по 4 этапам');
    expect(etaCaption(0)).toBeNull();
  });
});
