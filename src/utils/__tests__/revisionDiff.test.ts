import { describe, it, expect } from 'vitest';
import { buildRevisionDiff, segmentText } from '../revisionDiff';
import type { RevisionPatch } from '../patchApplier';

const SOURCE =
  'Он вышел на площадь и увидел пустые окна домов. Ветер гнал пыль по камням. Никого.';

const PATCHES: RevisionPatch[] = [
  { find: 'Он вышел на площадь', replace: 'Она вышла на площадь' },
  { find: 'Ветер гнал пыль по камням.', replace: 'Ветер гнал пыль по камням и бумагу.' },
];

describe('revisionDiff', () => {
  it('применённые правки дают счётчики и диапазоны в итоговом тексте', () => {
    const diff = buildRevisionDiff(5, SOURCE, PATCHES);

    expect(diff.total).toBe(2);
    expect(diff.applied).toBe(2);
    expect(diff.failed).toBe(0);
    expect(diff.aborted).toBe(false);
    expect(diff.ranges).toHaveLength(2);
    expect(diff.text).toContain('Она вышла на площадь');
    expect(diff.text).toContain('Ветер гнал пыль по камням и бумагу.');
  });

  it('диапазоны указывают ровно на заменённые фрагменты', () => {
    const diff = buildRevisionDiff(5, SOURCE, PATCHES);
    const changed = segmentText(diff.text, diff.ranges).filter(segment => segment.changed);

    expect(changed.map(segment => segment.text).join('')).toBe(
      'Она вышла на площадьВетер гнал пыль по камням и бумагу.'
    );
  });

  it('промах якоря не ломает панель: текст цел, правки не применены', () => {
    const diff = buildRevisionDiff(5, SOURCE, [
      { find: 'Такой цитаты в тексте нет.', replace: 'Что-то другое' },
    ]);

    expect(diff.aborted).toBe(true);
    expect(diff.applied).toBe(0);
    expect(diff.failed).toBe(1);
    expect(diff.ranges).toEqual([]);
    expect(diff.text).toBe(SOURCE);
    expect(diff.reasons[0]).toBeTruthy();
  });

  it('пустой набор правок — не ревизия, а отсутствие данных', () => {
    const diff = buildRevisionDiff(5, SOURCE, []);

    expect(diff.total).toBe(0);
    expect(diff.applied).toBe(0);
    expect(diff.ranges).toEqual([]);
    expect(diff.text).toBe(SOURCE);
  });

  it('сегментация не теряет текст между правками', () => {
    const segments = segmentText('abcdef', [{ start: 2, end: 4 }]);

    expect(segments).toEqual([
      { text: 'ab', changed: false },
      { text: 'cd', changed: true },
      { text: 'ef', changed: false },
    ]);
    expect(segmentText('', []).length).toBe(0);
    expect(segmentText('без правок', [])).toEqual([{ text: 'без правок', changed: false }]);
  });
});
