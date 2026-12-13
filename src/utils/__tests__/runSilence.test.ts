import { describe, it, expect } from 'vitest';
import { advanceSilence, RUN_SILENCE_MS } from '../runSilence';

const BASE = 1_700_000_000_000;

describe('runSilence / детектор тишины провайдера', () => {
  it('первые символы запускают отсчёт, а не тревогу', () => {
    const first = advanceSilence(null, BASE, 120);

    expect(first.silentSec).toBeNull();
    expect(first.tracker).toEqual({ at: BASE, chars: 120 });
  });

  it('44 секунды тишины молчат', () => {
    const first = advanceSilence(null, BASE, 120);
    const second = advanceSilence(first.tracker, BASE + 44_000, 120);

    expect(second.silentSec).toBeNull();
  });

  it('46 секунд тишины дают одно предупреждение с числом секунд', () => {
    const first = advanceSilence(null, BASE, 120);
    const second = advanceSilence(first.tracker, BASE + 46_000, 120);

    expect(second.silentSec).toBe(46);
    expect(RUN_SILENCE_MS).toBe(45_000);
  });

  it('прирост символов сбрасывает тревогу', () => {
    const first = advanceSilence(null, BASE, 120);
    const silent = advanceSilence(first.tracker, BASE + 60_000, 120);
    const resumed = advanceSilence(silent.tracker, BASE + 61_000, 400);

    expect(silent.silentSec).toBe(60);
    expect(resumed.silentSec).toBeNull();
    expect(resumed.tracker).toEqual({ at: BASE + 61_000, chars: 400 });
  });

  it('новый вызов с меньшим счётчиком считается началом потока', () => {
    const first = advanceSilence(null, BASE, 900);
    const restarted = advanceSilence(first.tracker, BASE + 5_000, 10);

    expect(restarted.silentSec).toBeNull();
    expect(restarted.tracker.chars).toBe(10);
  });

  it('тишина накапливается, пока счётчик стоит', () => {
    let tracker = advanceSilence(null, BASE, 0).tracker;
    tracker = advanceSilence(tracker, BASE + 50_000, 0).tracker;
    const later = advanceSilence(tracker, BASE + 120_000, 0);

    expect(later.silentSec).toBe(120);
  });
});
