import { describe, expect, it } from 'vitest';
import { formatBytes, formatPercent } from '../bytes';

/**
 * Единицы хранения.
 *
 * Ключевые обещания: единица выбирается по величине (а не «всегда КБ»),
 * дробная часть — через запятую и не больше одного знака, а занятость
 * хранилища читается тысячной долей процента, а не «0 %».
 */
describe('formatBytes', () => {
  it('мелкие числа остаются в байтах', () => {
    expect(formatBytes(0)).toBe('0 Б');
    expect(formatBytes(999)).toBe('999 Б');
    expect(formatBytes(1023)).toBe('1023 Б');
  });

  it('переключает единицу на границах 1024', () => {
    expect(formatBytes(1024)).toBe('1 КБ');
    expect(formatBytes(1024 * 1000)).toBe('1000 КБ');
    expect(formatBytes(1024 ** 2)).toBe('1 МБ');
    expect(formatBytes(1024 ** 3)).toBe('1 ГБ');
    expect(formatBytes(1024 ** 4)).toBe('1 ТБ');
  });

  it('дробная часть — через запятую, один знак до 10 единиц', () => {
    expect(formatBytes(1024 * 1.5)).toBe('1,5 КБ');
    expect(formatBytes(2663 * 1024)).toBe('2,6 МБ');
    expect(formatBytes(1024 * 12.75)).toBe('13 КБ');
  });

  it('квота браузера читается в гигабайтах', () => {
    expect(formatBytes(487357 * 1024 * 1024)).toBe('476 ГБ');
  });

  it('минус и мусор — ноль, а не «NaN Б»', () => {
    expect(formatBytes(-5)).toBe('0 Б');
    expect(formatBytes(Number.NaN)).toBe('0 Б');
  });
});

describe('formatPercent', () => {
  it('тысячные доли процента видны', () => {
    expect(formatPercent((2663 * 1024) / (487357 * 1024 * 1024))).toBe('0,001 %');
  });

  it('обычные доли — десятые, крупные — целые', () => {
    expect(formatPercent(0.063)).toBe('6,3 %');
    expect(formatPercent(0.42)).toBe('42 %');
    expect(formatPercent(1)).toBe('100 %');
  });

  it('ноль и мусор — ноль', () => {
    expect(formatPercent(0)).toBe('0 %');
    expect(formatPercent(Number.NaN)).toBe('0 %');
  });
});
