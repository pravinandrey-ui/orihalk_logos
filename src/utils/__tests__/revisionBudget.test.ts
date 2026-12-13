import { describe, expect, it } from 'vitest';
import { checkRevisionBudget } from '../revisionBudget';
import type { RevisionPatch } from '../patchApplier';

const BASE =
  'Вера вошла в комнату и села у окна. Слава спал. Она положила папку на стол и долго смотрела на дверь. За окном шумел дождь.';

const ORIGINAL = Array.from({ length: 10 }, (_value, index) => `${BASE} Фраза ${index}.`).join(' ');

const patch = (find: string, replace: string): RevisionPatch => ({ find, replace });

describe('checkRevisionBudget', () => {
  it('пропускает точечную правку в пределах бюджета', () => {
    const revised = ORIGINAL.replace('села у окна', 'стояла у окна');
    const report = checkRevisionBudget(ORIGINAL, revised, [
      patch('села у окна', 'стояла у окна'),
    ]);

    expect(report.overBudget).toBe(false);
    expect(report.patchCount).toBe(1);
    expect(report.changedPercent).toBeLessThan(35);
  });

  it('ловит полную переработку как выход за процент изменений', () => {
    const rewritten = Array.from(
      { length: 300 },
      (_value, index) => `Совершенно другое слово ${index}.`
    ).join(' ');
    const report = checkRevisionBudget(ORIGINAL, rewritten);

    expect(report.overBudget).toBe(true);
    expect(report.reasons.some(reason => reason.includes('изменено'))).toBe(true);
  });

  it('ловит слишком много патчей', () => {
    const patches = Array.from({ length: 20 }, (_value, index) =>
      patch(`Фраза ${index}`, `Фраза ${index + 1}`)
    );
    const report = checkRevisionBudget(ORIGINAL, ORIGINAL, patches);

    expect(report.patchCount).toBe(20);
    expect(report.overBudget).toBe(true);
    expect(report.reasons.some(reason => reason.includes('правок'))).toBe(true);
  });

  it('ловит новые сравнения и сенсорные маркеры', () => {
    const revised = `${ORIGINAL} Она смотрела, как дождь; он был словно стена; будто точно кто-то стоял рядом. В комнате пахло пылью и дождём.`;
    const report = checkRevisionBudget(ORIGINAL, revised, []);

    expect(report.newSimiles).toBeGreaterThan(2);
    expect(report.overBudget).toBe(true);
  });

  it('не применяет бюджет к короткому тексту', () => {
    const report = checkRevisionBudget('Короткий текст.', 'Другой короткий текст.', [
      patch('a', 'b'),
      patch('c', 'd'),
      patch('e', 'f'),
      patch('g', 'h'),
      patch('i', 'j'),
      patch('k', 'l'),
      patch('m', 'n'),
      patch('o', 'p'),
      patch('q', 'r'),
      patch('s', 't'),
      patch('u', 'v'),
      patch('w', 'x'),
      patch('y', 'z'),
    ]);

    expect(report.overBudget).toBe(false);
  });
});
