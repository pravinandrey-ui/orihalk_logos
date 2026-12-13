import { describe, expect, it } from 'vitest';
import {
  chaptersRangeLabel,
  issuesCountLabel,
  windowLabel,
  windowPromptLabel,
  windowWaitingLabel,
  windowsProgressLabel,
} from '../bookImport/labels';
import type { ImportWindow } from '../../types/bookImport';

/**
 * Подписи наборов — единственное место, где планировщик говорит по-русски.
 *
 * Главная проверка: набор из одной главы не называется «набором», а диапазон
 * глав печатается без повторов и без «пачки».
 */
function windowOf(index: number, chapterNumbers: number[]): ImportWindow {
  return { index, chapterNumbers, chars: 1_000 };
}

describe('подписи наборов', () => {
  it('набор из одной главы называется главой', () => {
    const single = windowOf(4, [12]);
    expect(windowLabel(single)).toBe('Глава 12');
    expect(windowPromptLabel(single)).toBe('Промпт главы 12');
    expect(windowWaitingLabel(single)).toBe('Ждём ответ по главе 12');
  });

  it('набор из нескольких глав называет номер и диапазон', () => {
    const set = windowOf(1, [6, 7, 8, 9]);
    expect(windowLabel(set)).toBe('Набор 2 · главы 6–9');
    expect(windowPromptLabel(set)).toBe('Промпт набора глав 6–9');
    expect(windowWaitingLabel(set)).toBe('Ждём ответ по главам 6–9');
  });

  it('разрыв в номерах печатается перечислением', () => {
    expect(chaptersRangeLabel([6, 8])).toBe('главы 6, 8');
    expect(chaptersRangeLabel([3])).toBe('глава 3');
  });

  it('счётчики склоняются по-русски', () => {
    expect(windowsProgressLabel(1, 1)).toBe('разобрано 1 из 1 набора');
    expect(windowsProgressLabel(1, 4)).toBe('разобрано 1 из 4 наборов');
    expect(issuesCountLabel(1)).toBe('1 замечание');
    expect(issuesCountLabel(2)).toBe('2 замечания');
    expect(issuesCountLabel(5)).toBe('5 замечаний');
  });
});
