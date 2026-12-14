import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories/book';
import { evaluatePlanGate } from '../planGate';

function bookWith(chapters: ReturnType<typeof makeChapter>[]) {
  return makeBook({ id: 'gate', chapters });
}

describe('evaluatePlanGate', () => {
  it('блокирует учреждение с номером, которого нет в каноне, и пропускает известное', () => {
    const book = bookWith([
      makeChapter({ number: 1, plan: 'Вера идёт в школу № 3 за детьми.' }),
      makeChapter({ number: 2, plan: 'Вера идёт в школу № 1412 за детьми.' }),
    ]);
    book.entities.characters.push({
      id: 'c1', name: 'Вера', description: '', school: 'школа № 1412',
    } as never);
    const flagged = evaluatePlanGate(book, 1).find(issue => issue.code === 'institution-number');
    expect(flagged?.severity).toBe('P1');
    expect(evaluatePlanGate(book, 2).some(issue => issue.code === 'institution-number')).toBe(false);
  });

  it('предупреждает о четвёртом одинаковом бите, но не останавливает прогон', () => {
    const chapters = [1, 2, 3, 4].map(number =>
      makeChapter({ number, plan: 'План', scenePlan: { beat: 'discovery' } as never })
    );
    const issues = evaluatePlanGate(bookWith(chapters), 4).filter(i => i.code === 'beat-repeat');
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('P1');
    expect(evaluatePlanGate(bookWith(chapters), 2).some(i => i.code === 'beat-repeat')).toBe(false);
  });

  it('называет пустой план и неполную карточку, не блокируя', () => {
    const empty = bookWith([makeChapter({ number: 1, plan: '' })]);
    expect(evaluatePlanGate(empty, 1).map(issue => [issue.code, issue.severity])).toEqual([
      ['plan-missing', 'P1'],
    ]);
    const partial = bookWith([
      makeChapter({ number: 1, plan: 'Герой входит.', scenePlan: { goal: 'Войти' } as never }),
    ]);
    expect(evaluatePlanGate(partial, 1).map(issue => issue.code)).toEqual(['scene-incomplete']);
    const card = bookWith([
      makeChapter({ number: 1, plan: 'Герой входит.', scenePlan: { beat: 'discovery', uniqueAction: 'открывает дверь' } as never }),
    ]);
    expect(evaluatePlanGate(card, 1).map(issue => issue.code)).not.toContain('scene-incomplete');
    expect(evaluatePlanGate(empty, 9)).toEqual([]);
  });
});
