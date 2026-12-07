import { describe, expect, it } from 'vitest';
import { formatCompactNumber } from '../numbers';

describe('formatCompactNumber', () => {
  it('оставляет числа до тысячи как есть', () => {
    expect(formatCompactNumber(0)).toBe('0');
    expect(formatCompactNumber(7)).toBe('7');
    expect(formatCompactNumber(950)).toBe('950');
  });

  it('сокращает тысячи до «K»', () => {
    expect(formatCompactNumber(1_500)).toBe('1.5K');
    expect(formatCompactNumber(15_000)).toBe('15K');
    expect(formatCompactNumber(313_000)).toBe('313K');
  });

  it('сокращает миллионы до «M»', () => {
    expect(formatCompactNumber(2_400_000)).toBe('2.4M');
    expect(formatCompactNumber(12_000_000)).toBe('12M');
  });

  it('не показывает «1000K» на границе единиц', () => {
    expect(formatCompactNumber(999_999)).toBe('1M');
  });

  it('сохраняет знак и защищается от нечисловых значений', () => {
    expect(formatCompactNumber(-2_500)).toBe('-2.5K');
    expect(formatCompactNumber(Number.NaN)).toBe('0');
  });
});
