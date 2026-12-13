import { describe, it, expect } from 'vitest';
import { normalizeForQuoteMatch } from '../entityFields';

describe('normalizeForQuoteMatch', () => {
  it('trims surrounding whitespace and lowercases', () => {
    expect(normalizeForQuoteMatch('  Компас  ')).toBe('компас');
  });

  it('collapses inner whitespace, including newlines and tabs, to single spaces', () => {
    expect(normalizeForQuoteMatch('он   шёл\n\nдомой')).toBe('он шёл домой');
    expect(normalizeForQuoteMatch('а\t б')).toBe('а б');
  });

  it('сводит кавычки и тире к одному виду', () => {
    expect(normalizeForQuoteMatch('«Компас» — на столе')).toBe('"компас" - на столе');
    expect(normalizeForQuoteMatch('“Компас” – на столе')).toBe('"компас" - на столе');
  });

  it('handles empty and whitespace-only input', () => {
    expect(normalizeForQuoteMatch('')).toBe('');
    expect(normalizeForQuoteMatch('   \n  ')).toBe('');
  });

  it('tolerates a nullish value', () => {
    expect(normalizeForQuoteMatch(undefined as unknown as string)).toBe('');
  });

  it('is idempotent', () => {
    const once = normalizeForQuoteMatch('  Он  Шёл  ');
    expect(normalizeForQuoteMatch(once)).toBe(once);
  });
});
