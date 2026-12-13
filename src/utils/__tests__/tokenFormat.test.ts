import { describe, expect, it } from 'vitest';
import {
  approximateTokens,
  formatExactTokens,
  formatTokens,
  sourceLabel,
  tokenTitle,
} from '../tokenFormat';

/**
 * Один форматтер токенов на всё приложение: компактная запись для тесных мест,
 * точное число для `title`, единые подписи источника.
 */

describe('formatTokens', () => {
  it('до тысячи — целое число как есть', () => {
    expect(formatTokens(0)).toBe('0');
    expect(formatTokens(980)).toBe('980');
  });

  it('тысячи — с подписью «тыс.» и одной десятой до 10', () => {
    expect(formatTokens(1_000)).toBe('1 тыс.');
    expect(formatTokens(12_000)).toBe('12 тыс.');
    expect(formatTokens(12_400)).toBe('12 тыс.');
    expect(formatTokens(340_000)).toBe('340 тыс.');
    expect(formatTokens(520_400)).toBe('520 тыс.');
  });

  it('миллионы — с подписью «млн»', () => {
    expect(formatTokens(1_200_000)).toBe('1.2 млн');
    expect(formatTokens(1_100_000)).toBe('1.1 млн');
    expect(formatTokens(12_000_000)).toBe('12 млн');
  });

  it('мусор и отрицательные значения читаются как ноль', () => {
    expect(formatTokens(Number.NaN)).toBe('0');
    expect(formatTokens(-500)).toBe('0');
  });
});

describe('formatExactTokens и tokenTitle', () => {
  it('точное число с разбивкой по разрядам', () => {
    expect(formatExactTokens(1_234_567)).toBe('1 234 567');
    expect(formatExactTokens(980)).toBe('980');
  });

  it('подпись title говорит, что это токены', () => {
    expect(tokenTitle(1_234_567)).toBe('1 234 567 токенов');
  });
});

describe('sourceLabel и оценка', () => {
  it('подписи источника одинаковы везде', () => {
    expect(sourceLabel('input')).toBe('вход');
    expect(sourceLabel('output')).toBe('ответ');
    expect(sourceLabel('cache')).toBe('кэш');
  });

  it('оценка всегда с «≈»', () => {
    expect(approximateTokens(1_200_000)).toBe('≈ 1.2 млн');
  });
});
