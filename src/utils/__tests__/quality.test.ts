import { describe, it, expect } from 'vitest';
import { CritiqueResult } from '../../types/agent';
import {
  averageCritiqueScore,
  compositeQuality,
  qualityBreakdown,
  qualityDelta,
  QUALITY_DROP_THRESHOLD,
  QUALITY_WEIGHTS,
  REVISION_SKIP_AVG_SCORE,
} from '../quality';

function critique(pacing: number, dialogue: number, emotional: number): CritiqueResult {
  return {
    pacingScore: pacing,
    dialogueScore: dialogue,
    emotionalImpactScore: emotional,
    analysisSummary: '',
    strengths: [],
    weaknesses: [],
    concreteSuggestions: [],
  };
}

describe('compositeQuality', () => {
  it('maps the 1..10 boundaries to 0..100', () => {
    expect(compositeQuality(critique(1, 1, 1))).toBe(0);
    expect(compositeQuality(critique(10, 10, 10))).toBe(100);
  });

  it('clamps out-of-range scores into the 1..10 window', () => {
    expect(compositeQuality(critique(0, 0, 0))).toBe(0);
    expect(compositeQuality(critique(11, 11, 11))).toBe(100);
  });

  it('grows monotonically with any subscore', () => {
    const base = compositeQuality(critique(5, 5, 5));
    expect(compositeQuality(critique(6, 5, 5))).toBeGreaterThan(base);
    expect(compositeQuality(critique(5, 6, 5))).toBeGreaterThan(base);
    expect(compositeQuality(critique(5, 5, 6))).toBeGreaterThan(base);
    expect(compositeQuality(critique(7, 7, 7))).toBeGreaterThan(base);
  });

  it('keeps the declared weights normalized to 1', () => {
    const sum = QUALITY_WEIGHTS.pacing + QUALITY_WEIGHTS.dialogue + QUALITY_WEIGHTS.emotional;
    expect(sum).toBeCloseTo(1, 5);
  });

  it('exposes rounded subscale breakdown', () => {
    const b = qualityBreakdown(critique(10, 1, 10));
    expect(b.pacing).toBe(100);
    expect(b.dialogue).toBe(0);
    expect(b.emotional).toBe(100);
    expect(b.composite).toBe(70);
  });
});

describe('averageCritiqueScore', () => {
  it('averages the three subscales', () => {
    expect(averageCritiqueScore(critique(10, 10, 10))).toBe(10);
    expect(averageCritiqueScore(critique(1, 1, 1))).toBe(1);
    expect(averageCritiqueScore(critique(9, 8, 8))).toBeCloseTo(8.33, 2);
  });

  it('keeps the revision threshold at 8 (chapter is good at exactly 8)', () => {
    expect(REVISION_SKIP_AVG_SCORE).toBe(8);
    expect(averageCritiqueScore(critique(8, 8, 8))).toBeGreaterThanOrEqual(REVISION_SKIP_AVG_SCORE);
    expect(averageCritiqueScore(critique(8, 8, 7))).toBeLessThan(REVISION_SKIP_AVG_SCORE);
  });

  it('yields NaN for non-numeric subscales so the gate never trips', () => {
    const broken = { ...critique(8, 8, 8), pacingScore: undefined as unknown as number };
    expect(averageCritiqueScore(broken)).toBeNaN();
    expect(averageCritiqueScore(broken) >= REVISION_SKIP_AVG_SCORE).toBe(false);
  });
});

describe('qualityDelta', () => {
  it('flags improvement beyond the threshold as better', () => {
    const d = qualityDelta(critique(5, 5, 5), critique(6, 6, 6));
    expect(d.delta).toBeGreaterThan(QUALITY_DROP_THRESHOLD);
    expect(d.verdict).toBe('better');
  });

  it('flags a drop beyond the threshold as worse', () => {
    const d = qualityDelta(critique(6, 6, 6), critique(5, 5, 5));
    expect(d.delta).toBeLessThan(-QUALITY_DROP_THRESHOLD);
    expect(d.verdict).toBe('worse');
  });

  it('treats identical scores as parity', () => {
    expect(qualityDelta(critique(7, 4, 9), critique(7, 4, 9)).verdict).toBe('parity');
  });

  it('counts small movements within the threshold as parity', () => {
    const before = critique(5, 5, 5);
    const after = critique(6, 6, 6); // ~+12 points
    expect(qualityDelta(before, after, 20).verdict).toBe('parity');
    expect(qualityDelta(after, before, 20).verdict).toBe('parity');
  });

  it('reports before/after indices consistently with compositeQuality', () => {
    const before = critique(3, 8, 5);
    const after = critique(4, 8, 6);
    const d = qualityDelta(before, after);
    expect(d.before).toBe(compositeQuality(before));
    expect(d.after).toBe(compositeQuality(after));
    expect(d.delta).toBe(d.after - d.before);
  });
});
