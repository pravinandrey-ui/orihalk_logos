import { describe, it, expect } from 'vitest';
import { splitPlanTitle, withTitleDirective } from '../runner';

describe('splitPlanTitle', () => {
  it('extracts the title from the first line and removes it from the plan', () => {
    const { title, plan } = splitPlanTitle('НАЗВАНИЕ: Тихий маяк\n1. ЦЕЛЬ И КОНФЛИКТ\nПобег.');

    expect(title).toBe('Тихий маяк');
    expect(plan).toBe('1. ЦЕЛЬ И КОНФЛИКТ\nПобег.');
  });

  it('tolerates markdown emphasis and repeated separators', () => {
    const lines = [
      '**НАЗВАНИЕ:** Тихий маяк',
      'НАЗВАНИЕ: **Тихий маяк**',
      '### НАЗВАНИЕ — Тихий маяк',
      'НАЗВАНИЕ:: Тихий маяк',
      '*НАЗВАНИЕ*: Тихий маяк',
    ];

    for (const line of lines) {
      expect(splitPlanTitle(`${line}\n1. ЦЕЛЬ`)).toEqual({ title: 'Тихий маяк', plan: '1. ЦЕЛЬ' });
    }
  });

  it('skips leading blank lines before the title', () => {
    expect(splitPlanTitle('\n\nНАЗВАНИЕ: Тихий маяк\nПлан')).toEqual({
      title: 'Тихий маяк',
      plan: 'План',
    });
  });

  it('returns the plan untouched when there is no title line', () => {
    const raw = '1. ЦЕЛЬ И КОНФЛИКТ\nПобег.';

    expect(splitPlanTitle(raw)).toEqual({ title: '', plan: raw });
  });

  it('срезает длинное название модели до 7 слов и убирает многоточие', () => {
    const raw =
      'НАЗВАНИЕ: Та ночь, когда всё изменилось и никто об этом не пожалел…\nПлан';

    expect(splitPlanTitle(raw)).toEqual({
      title: 'Та ночь, когда всё изменилось и никто',
      plan: 'План',
    });
  });
});

describe('withTitleDirective', () => {
  it('appends the directive when the system prompt never mentions the title', () => {
    const user = 'План главы 3';

    const result = withTitleDirective('Ты — архитектор сюжета.', user);

    expect(result.startsWith(user)).toBe(true);
    expect(result).toContain('НАЗВАНИЕ');
  });

  it('leaves the task untouched when the system prompt already asks for НАЗВАНИЕ', () => {
    const user = 'План главы 3';

    expect(withTitleDirective('Первая строка — НАЗВАНИЕ: <название>', user)).toBe(user);
  });
});
