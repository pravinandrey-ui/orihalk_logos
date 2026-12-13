import { describe, expect, it } from 'vitest';
import {
  acceptanceShare,
  isNoisyAgent,
  mergeRemarkBreakdown,
  NOISY_AGENT_MIN_OFFERED,
} from '../revisionUsefulness';

describe('полезность замечаний', () => {
  it('склеивает главы, не теряя источники', () => {
    const merged = mergeRemarkBreakdown(
      { critic: { offered: 4, accepted: 2 }, beta: { offered: 2, accepted: 0 } },
      { critic: { offered: 6, accepted: 3 }, plan: { offered: 1, accepted: 1 } }
    );

    expect(merged).toEqual({
      critic: { offered: 10, accepted: 5 },
      beta: { offered: 2, accepted: 0 },
      plan: { offered: 1, accepted: 1 },
    });
  });

  it('доля принятых — 0..1, пустой источник — null', () => {
    expect(acceptanceShare({ offered: 4, accepted: 1 })).toBe(0.25);
    expect(acceptanceShare({ offered: 0, accepted: 0 })).toBeNull();
    expect(acceptanceShare(undefined)).toBeNull();
  });

  it('шумным считается агент после пяти замечаний и ниже 40 %', () => {
    expect(isNoisyAgent({ offered: NOISY_AGENT_MIN_OFFERED - 1, accepted: 0 })).toBe(false);
    expect(isNoisyAgent({ offered: 5, accepted: 2 })).toBe(false);
    expect(isNoisyAgent({ offered: 5, accepted: 1 })).toBe(true);
    // План — обязательство главы, а не совет: даже при низкой доле он не «шум».
    expect(isNoisyAgent({ offered: 10, accepted: 10 })).toBe(false);
  });
});
