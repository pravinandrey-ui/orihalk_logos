import { describe, expect, it } from 'vitest';
import { BOOK_IMPORT_LIMITS, formatCharLimit } from '../limits';

/**
 * Подпись лимита импорта — то, что пользователь читает под зоной загрузки.
 *
 * Технический лимит остаётся числом в `BOOK_IMPORT_LIMITS`; проверяем, что
 * наружу он превращается в читаемое «4 млн», а не в «4 000 тыс.».
 */
describe('formatCharLimit', () => {
  it('миллионы — до «млн»', () => {
    expect(formatCharLimit(4_000_000)).toBe('4 млн');
    expect(formatCharLimit(BOOK_IMPORT_LIMITS.maxTextChars)).toBe('4 млн');
    expect(formatCharLimit(1_500_000)).toBe('1,5 млн');
  });

  it('крупные тысячи — до «тыс.»', () => {
    expect(formatCharLimit(250_000)).toBe('250 тыс.');
    expect(formatCharLimit(10_000)).toBe('10 тыс.');
  });

  it('малые значения показывает как есть', () => {
    expect(formatCharLimit(900)).toBe('900');
    expect(formatCharLimit(9_999)).toBe('9999');
  });
});
