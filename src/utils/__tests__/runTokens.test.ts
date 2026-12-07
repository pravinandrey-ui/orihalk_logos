import { describe, expect, it } from 'vitest';
import {
  crossedTokenThreshold,
  describeStopReason,
  describeTokens,
  formatTokenThreshold,
  hasHitTokenLimit,
  remainingTokens,
  resolveWarnTokens,
  tokenLevel,
} from '../runTokens';
import { DEFAULT_WARN_TOKENS } from '../uiPrefs';

/**
 * Сторож расхода прогона в токенах: мягкий порог (тост, прогон продолжается) и
 * жёсткий лимит (прогон встаёт сам).
 */

describe('resolveWarnTokens', () => {
  it('берёт порог из настроек, а мусор отбрасывает в дефолт', () => {
    expect(resolveWarnTokens(300_000)).toBe(300_000);
    expect(resolveWarnTokens(0)).toBe(DEFAULT_WARN_TOKENS);
    expect(resolveWarnTokens(-1)).toBe(DEFAULT_WARN_TOKENS);
    expect(resolveWarnTokens(null)).toBe(DEFAULT_WARN_TOKENS);
    expect(resolveWarnTokens(Number.NaN)).toBe(DEFAULT_WARN_TOKENS);
  });
});

describe('tokenLevel', () => {
  it('на нуле — «ok», а не тревога', () => {
    expect(tokenLevel(0, 500_000)).toBe('ok');
    expect(tokenLevel(Number.NaN, 500_000)).toBe('ok');
  });

  it('порог и двойной порог дают warn и over', () => {
    expect(tokenLevel(499_999, 500_000)).toBe('ok');
    expect(tokenLevel(500_000, 500_000)).toBe('warn');
    expect(tokenLevel(1_000_000, 500_000)).toBe('over');
  });

  it('тост показывается один раз на переход', () => {
    expect(crossedTokenThreshold('ok', 'warn')).toBe(true);
    expect(crossedTokenThreshold('warn', 'over')).toBe(false);
    expect(crossedTokenThreshold('ok', 'ok')).toBe(false);
  });
});

describe('hasHitTokenLimit', () => {
  it('без лимита не срабатывает никогда', () => {
    expect(hasHitTokenLimit(10_000_000, null)).toBe(false);
    expect(hasHitTokenLimit(10_000_000, undefined)).toBe(false);
    expect(hasHitTokenLimit(10_000_000, 0)).toBe(false);
  });

  it('срабатывает при достижении и превышении лимита', () => {
    expect(hasHitTokenLimit(999_999, 1_000_000)).toBe(false);
    expect(hasHitTokenLimit(1_000_000, 1_000_000)).toBe(true);
    expect(hasHitTokenLimit(1_050_000, 1_000_000)).toBe(true);
  });

  it('remainingTokens считает остаток и не уходит в минус', () => {
    expect(remainingTokens(400_000, 1_000_000)).toBe(600_000);
    expect(remainingTokens(1_400_000, 1_000_000)).toBe(0);
    expect(remainingTokens(400_000, null)).toBeNull();
  });
});

describe('подписи', () => {
  it('расход и порог читаются одинаковой записью', () => {
    expect(describeTokens(1_200_000)).toBe('≈1.2 млн');
    expect(formatTokenThreshold(500_000)).toBe('500 тыс.');
  });

  it('статус остановки по лимиту объясняет числа, а не только слово «лимит»', () => {
    expect(describeStopReason(1_100_000, 1_000_000, 4)).toBe(
      'Остановлено по лимиту: 1.1 млн из 1 млн · пройдено 4 гл.'
    );
    expect(describeStopReason(1_100_000, 1_000_000, 0)).toBe(
      'Остановлено по лимиту: 1.1 млн из 1 млн'
    );
  });
});
