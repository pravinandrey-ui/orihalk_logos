import { describe, it, expect } from 'vitest';
import type { Book } from '../../types/book';
import type { PlotLine } from '../../types/entities';
import type { FinalePlanResult } from '../../types/finale';
import { makeBook, makeChapter } from '../../test/factories/book';
import { describeFinaleDrift, finalePlanDrift } from '../finaleProgress';

/**
 * Контроль дрейфа «план завершения ↔ факт».
 *
 * Проверяется обещание причины: глава с текстом, которой план назначал закрытие
 * линии, а линия осталась открытой, — это факт книги, а не событие прогона.
 * Никакого нового хранилища: всё считается из `lastPlan` и Библии.
 */

function plotLine(name: string, status: PlotLine['status'] = 'in_progress'): PlotLine {
  return {
    id: `plot-${name}`,
    name,
    description: `Суть линии «${name}».`,
    status,
    importance: 'main',
    canonFacts: [],
    details: '',
  };
}

function plan(closes: string[], number = 2): FinalePlanResult {
  return {
    mode: 'closed',
    completeness: 40,
    verdict: 'Часть линий открыта.',
    suggestions: [],
    threads: [],
    chapters: [
      {
        number,
        title: 'Развязка',
        plan: 'Герой отдаёт артефакт.',
        closes,
        kind: 'existing',
      },
    ],
    chapterCountDelta: 0,
  };
}

function bookWith(overrides: Partial<Book> = {}): Book {
  return makeBook({
    generationConfig: { targetChapterCount: 5 } as Book['generationConfig'],
    chapters: [
      makeChapter({ id: 'c1', number: 1, content: 'Первая глава.' }),
      makeChapter({ id: 'c2', number: 2, content: 'Вторая глава.' }),
    ],
    entities: {
      characters: [],
      locations: [],
      items: [],
      plotLines: [plotLine('Главный конфликт')],
    },
    finaleConfig: { mode: 'closed', lastPlan: plan(['Главный конфликт']) },
    ...overrides,
  });
}

describe('finalePlanDrift', () => {
  it('находит линию, закрытие которой назначено написанной главе и не состоялось', () => {
    const drift = finalePlanDrift(bookWith());

    expect(drift).toHaveLength(1);
    expect(drift[0]).toMatchObject({
      chapterNumber: 2,
      chapterId: 'c2',
      lineName: 'Главный конфликт',
      status: 'in_progress',
    });
    expect(describeFinaleDrift(drift)).toContain(
      'Глава 2 не закрыла линию «Главный конфликт»'
    );
  });

  it('закрытая линия дрейфом не считается', () => {
    const book = bookWith();
    book.entities.plotLines = [plotLine('Главный конфликт', 'resolved')];

    expect(finalePlanDrift(book)).toEqual([]);
    expect(describeFinaleDrift([])).toBe('');
  });

  it('неписаная глава не провалила план: назначение — ещё не долг', () => {
    const book = bookWith({
      chapters: [
        makeChapter({ id: 'c1', number: 1, content: 'Первая глава.' }),
        makeChapter({ id: 'c2', number: 2, content: '' }),
      ],
    });

    expect(finalePlanDrift(book)).toEqual([]);
  });

  it('без плана завершения и у сборника дрейфа нет', () => {
    expect(finalePlanDrift(bookWith({ finaleConfig: undefined }))).toEqual([]);
    expect(finalePlanDrift(null)).toEqual([]);

    const collection = bookWith({ kind: 'collection' });
    expect(finalePlanDrift(collection)).toEqual([]);
  });

  it('линия вне Библии не дрейф: сверять нечего', () => {
    const book = bookWith();
    book.finaleConfig = { mode: 'closed', lastPlan: plan(['Линия-призрак']) };

    expect(finalePlanDrift(book)).toEqual([]);
  });

  it('сравнение имён не зависит от регистра и лишних пробелов', () => {
    const book = bookWith();
    book.finaleConfig = { mode: 'closed', lastPlan: plan(['  главный   КОНФЛИКТ ']) };

    expect(finalePlanDrift(book)).toHaveLength(1);
  });

  it('в строке видно, что расхождений несколько', () => {
    const book = bookWith();
    book.entities.plotLines = [plotLine('Главный конфликт'), plotLine('Линия Ирис')];
    book.finaleConfig = { mode: 'closed', lastPlan: plan(['Главный конфликт', 'Линия Ирис']) };

    const drift = finalePlanDrift(book);
    expect(drift).toHaveLength(2);
    expect(describeFinaleDrift(drift)).toContain('Ещё линий с тем же расхождением: 1.');
  });
});
