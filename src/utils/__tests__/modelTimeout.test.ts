import { describe, it, expect } from 'vitest';
import {
  CLOUD_DEFAULT_TIMEOUT_MS,
  LOCAL_DEFAULT_TIMEOUT_MS,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  clampTimeoutMs,
  defaultTimeoutMs,
  minutesToTimeoutMs,
  resolveIdleTimeoutMs,
  resolveProviderTimeoutMs,
  suggestTimeoutMs,
  timeoutMsToMinutes,
} from '../modelTimeout';

describe('resolveProviderTimeoutMs', () => {
  it('без явного значения берёт дефолт провайдера', () => {
    expect(resolveProviderTimeoutMs('openai', {})).toBe(CLOUD_DEFAULT_TIMEOUT_MS);
    expect(resolveProviderTimeoutMs('local', {})).toBe(LOCAL_DEFAULT_TIMEOUT_MS);
    expect(defaultTimeoutMs('local')).toBe(15 * 60_000);
    expect(defaultTimeoutMs('opencodeGo')).toBe(15 * 60_000);
    expect(defaultTimeoutMs('openrouter')).toBe(CLOUD_DEFAULT_TIMEOUT_MS);
  });

  it('явное значение важнее дефолта', () => {
    expect(resolveProviderTimeoutMs('openai', { timeoutMs: 7 * 60_000 })).toBe(7 * 60_000);
  });

  it('держит значение в коридоре 60 с … 30 мин', () => {
    expect(resolveProviderTimeoutMs('local', { timeoutMs: 1_000 })).toBe(MIN_TIMEOUT_MS);
    expect(resolveProviderTimeoutMs('local', { timeoutMs: 10 * 60 * 60_000 })).toBe(MAX_TIMEOUT_MS);
    expect(clampTimeoutMs(Number.NaN)).toBe(MIN_TIMEOUT_MS);
  });
});

describe('resolveIdleTimeoutMs', () => {
  it('у локального провайдера сторожа тишины нет', () => {
    // Раньше четверть от 15 минут обрезалась до трёх и рвала расчёт большого
    // промпта на своей машине — отсюда `null`.
    expect(resolveIdleTimeoutMs('local', { timeoutMs: 15 * 60_000 })).toBeNull();
    expect(resolveIdleTimeoutMs('local', {})).toBeNull();
    expect(resolveIdleTimeoutMs('local', { timeoutMs: MAX_TIMEOUT_MS })).toBeNull();
  });

  it('у облака — четверть общего лимита в коридоре 1–3 минуты', () => {
    // 5 минут дефолта → 75 с, внутри коридора.
    expect(resolveIdleTimeoutMs('openai', {})).toBe(75_000);
    // 30 минут → 7,5 минут, обрезается до трёх.
    expect(resolveIdleTimeoutMs('openai', { timeoutMs: MAX_TIMEOUT_MS })).toBe(3 * 60_000);
    // Минута общего лимита → 15 с, поднимается до минуты.
    expect(resolveIdleTimeoutMs('openai', { timeoutMs: MIN_TIMEOUT_MS })).toBe(MIN_TIMEOUT_MS);
  });
});

describe('suggestTimeoutMs', () => {
  it('растёт вместе с измеренным временем и упирается в максимум', () => {
    const fast = suggestTimeoutMs({ firstTokenMs: 500, totalMs: 2_000, approxTokensPerSec: 20 });
    const slow = suggestTimeoutMs({ firstTokenMs: 3_400, totalMs: 12_800, approxTokensPerSec: 7.2 });
    const hopeless = suggestTimeoutMs({
      firstTokenMs: 60_000,
      totalMs: 900_000,
      approxTokensPerSec: 1,
    });

    expect(slow).toBeGreaterThan(fast);
    expect(slow).toBeLessThan(hopeless);
    expect(hopeless).toBe(MAX_TIMEOUT_MS);
    expect(fast).toBeGreaterThanOrEqual(MIN_TIMEOUT_MS);
  });

  it('для медленной модели даёт минуты, а не секунды', () => {
    // 12,8 с пробного ответа → ожидаем около 15 минут на главу.
    expect(timeoutMsToMinutes(suggestTimeoutMs({ firstTokenMs: 3_400, totalMs: 12_800, approxTokensPerSec: 7.2 }))).toBe(15);
  });
});

describe('минуты ↔ миллисекунды', () => {
  it('переводит туда и обратно в пределах коридора', () => {
    expect(minutesToTimeoutMs(15)).toBe(15 * 60_000);
    expect(timeoutMsToMinutes(15 * 60_000)).toBe(15);
    expect(timeoutMsToMinutes(minutesToTimeoutMs(0.1))).toBe(timeoutMsToMinutes(MIN_TIMEOUT_MS));
  });
});
