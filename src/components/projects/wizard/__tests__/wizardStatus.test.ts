import { describe, expect, it } from 'vitest';
import { STATUS_SET, STATUS_UNSET, statusOf } from '../wizardStatus';

/**
 * Словарь статусов мастера.
 *
 * Одна формулировка без рода — это и есть правило: «Задана» / «Задан» / «Заданы»
 * больше не появляются по месту, потому что строки живут только здесь.
 */
describe('wizardStatus', () => {
  it('два слова на два состояния, оба с большой буквы', () => {
    expect(STATUS_SET).toBe('Задано');
    expect(STATUS_UNSET).toBe('Не задано');
    for (const status of [STATUS_SET, STATUS_UNSET]) {
      expect(status[0]).toBe(status[0].toUpperCase());
    }
  });

  it('statusOf отвечает по факту значения', () => {
    expect(statusOf(true)).toBe(STATUS_SET);
    expect(statusOf(false)).toBe(STATUS_UNSET);
  });
});
