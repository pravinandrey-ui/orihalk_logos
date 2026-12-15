import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories/book';
import { emptyEntities } from '../../test/factories';
import { evaluatePlanGate } from '../planGate';
import type { PlotLine } from '../../types/entities';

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

  it('усиленный контракт сцены предупреждает о неполном сдвиге/времени, но не блокирует', () => {
    const book = bookWith([
      makeChapter({
        number: 1,
        plan: 'Герой входит.',
        scenePlan: { beat: 'discovery', uniqueAction: 'открывает дверь' },
      }),
    ]);
    const issues = evaluatePlanGate(book, 1);
    const contract = issues.find(issue => issue.code === 'scene-contract');
    expect(contract?.severity).toBe('P1');
    expect(contract?.message).toContain('powerShift');
    expect(issues.some(issue => issue.severity === 'P0')).toBe(false);
  });

  it('новые сущности в introduces не блокируются: учреждение остаётся P1', () => {
    const book = bookWith([
      makeChapter({
        number: 1,
        plan: 'Герой идёт в школу № 314.',
        scenePlan: {
          beat: 'discovery',
          uniqueAction: 'находит пропуск',
          powerShift: 'knowledge',
          time: 'утро',
          introduces: 'школа № 314 и новый герой',
        },
      }),
    ]);
    const issues = evaluatePlanGate(book, 1);
    expect(issues.find(issue => issue.code === 'institution-number')?.severity).toBe('P1');
    expect(issues.some(issue => issue.severity === 'P0')).toBe(false);
  });
});

function plotLine(overrides: Partial<PlotLine> = {}): PlotLine {
  return {
    id: 'pl-1',
    name: 'Тайна письма',
    description: '',
    status: 'in_progress',
    importance: 'main',
    ...overrides,
  };
}

describe('обязательства сюжетных линий в planGate', () => {
  it('закрытие линии раньше назначенной главы плана финала — P0', () => {
    const line = plotLine();
    const book = makeBook({
      chapters: [
        makeChapter({
          number: 2,
          plan: 'Герой закрывает тайну письма.',
          scenePlan: {
            beat: 'consequence',
            uniqueAction: 'сжигает письмо',
            powerShift: 'knowledge',
            time: 'ночь',
            resolves: 'Тайна письма',
          },
        }),
      ],
      entities: { ...emptyEntities(), plotLines: [line] },
      finaleConfig: {
        mode: 'closed',
        lastPlan: {
          mode: 'closed',
          completeness: 0,
          verdict: '',
          suggestions: [],
          threads: [],
          chapters: [{ number: 5, title: 'Развязка', plan: '', closes: ['Тайна письма'], kind: 'existing' }],
          chapterCountDelta: 0,
        },
      },
    });
    const issue = evaluatePlanGate(book, 2).find(
      item => item.code === 'plotline-premature-resolve'
    );
    expect(issue?.severity).toBe('P0');
    expect(issue?.message).toContain('главе 5');
  });

  it('закрытие основной линии без плана финала — только P1', () => {
    const line = plotLine();
    const book = makeBook({
      chapters: [
        makeChapter({
          number: 1,
          plan: 'Герой закрывает линию.',
          scenePlan: {
            beat: 'consequence',
            uniqueAction: 'признаётся',
            powerShift: 'trust',
            time: 'вечер',
            resolves: 'Тайна письма',
          },
        }),
      ],
      generationConfig: {
        steps: ['plan', 'text'],
        targetChapterCount: 5,
        pauseBetweenChapters: true,
      },
      entities: { ...emptyEntities(), plotLines: [line] },
    });
    const issue = evaluatePlanGate(book, 1).find(
      item => item.code === 'plotline-premature-resolve'
    );
    expect(issue?.severity).toBe('P1');
  });

  it('невыполненное обязательство раскрыть при закрытии проходит предупреждением, выполненное — молчит', () => {
    const missed = makeBook({
      chapters: [
        makeChapter({
          number: 3,
          plan: 'Герой закрывает линию и сжигает письмо.',
          scenePlan: {
            beat: 'consequence',
            uniqueAction: 'сжигает письмо',
            powerShift: 'knowledge',
            time: 'ночь',
            resolves: 'Тайна письма',
          },
        }),
      ],
      entities: {
        ...emptyEntities(),
        plotLines: [plotLine({ mustReveal: ['печать поддельная'] })],
      },
    });
    const issue = evaluatePlanGate(missed, 3).find(item => item.code === 'plotline-obligation');
    expect(issue?.severity).toBe('P1');
    expect(issue?.message).toContain('раскрыть: печать поддельная');

    missed.chapters[0].plan = 'Герой узнаёт, что печать поддельная, и закрывает линию письма.';
    expect(evaluatePlanGate(missed, 3).some(item => item.code === 'plotline-obligation')).toBe(false);
  });

  it('закрытие уже закрытой линии — предупреждение', () => {
    const book = makeBook({
      chapters: [
        makeChapter({
          number: 2,
          plan: 'Маяк снова закрывают.',
          scenePlan: {
            beat: 'consequence',
            uniqueAction: 'гасит маяк',
            powerShift: 'power',
            time: 'ночь',
            resolves: 'Маяк',
          },
        }),
      ],
      entities: {
        ...emptyEntities(),
        plotLines: [plotLine({ name: 'Маяк', status: 'resolved' })],
      },
    });
    const issue = evaluatePlanGate(book, 2).find(item => item.code === 'plotline-closed');
    expect(issue?.severity).toBe('P1');
  });

  it('преждевременное раскрытие из канона — предупреждение', () => {
    const book = makeBook({
      canon: { reveals: [{ fact: 'печать поддельная', notBeforeChapter: 4 }] },
      chapters: [
        makeChapter({
          number: 1,
          plan: 'Герой понимает: печать поддельная.',
          scenePlan: {
            beat: 'discovery',
            uniqueAction: 'сверяет оттиск',
            powerShift: 'knowledge',
            time: 'утро',
          },
        }),
      ],
    });
    const issue = evaluatePlanGate(book, 1).find(item => item.code === 'premature-reveal');
    expect(issue?.severity).toBe('P1');
    expect(issue?.message).toContain('главы 4');
  });
});
