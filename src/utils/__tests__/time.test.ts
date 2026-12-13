import { describe, it, expect } from 'vitest';
import { formatRelativeTime } from '../time';

const NOW = new Date('2026-10-14T12:00:00Z').getTime();
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

describe('formatRelativeTime', () => {
  it('reports "только что" within the first minute', () => {
    expect(formatRelativeTime(NOW - 5 * 1000, NOW)).toBe('только что');
    expect(formatRelativeTime(NOW, NOW)).toBe('только что');
  });

  it('reports minutes with correct pluralization', () => {
    expect(formatRelativeTime(NOW - 5 * MIN, NOW)).toBe('5 минут назад');
    expect(formatRelativeTime(NOW - 1 * MIN, NOW)).toBe('1 минуту назад');
    expect(formatRelativeTime(NOW - 2 * MIN, NOW)).toBe('2 минуты назад');
  });

  it('reports hours', () => {
    expect(formatRelativeTime(NOW - 3 * HOUR, NOW)).toBe('3 часа назад');
    expect(formatRelativeTime(NOW - 1 * HOUR, NOW)).toBe('1 час назад');
  });

  it('reports "вчера" for exactly one day', () => {
    expect(formatRelativeTime(NOW - 25 * HOUR, NOW)).toBe('вчера');
  });

  it('reports days within the week', () => {
    expect(formatRelativeTime(NOW - 3 * 24 * HOUR, NOW)).toBe('3 дня назад');
    expect(formatRelativeTime(NOW - 5 * 24 * HOUR, NOW)).toBe('5 дней назад');
  });

  it('falls back to a date beyond a week', () => {
    const long = NOW - 30 * 24 * HOUR;
    expect(formatRelativeTime(long, NOW)).toBe(new Date(long).toLocaleDateString('ru-RU'));
  });

  it('handles future timestamps gracefully', () => {
    expect(formatRelativeTime(NOW + 5 * MIN, NOW)).toBe('только что');
  });
});
