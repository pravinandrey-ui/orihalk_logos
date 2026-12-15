import { describe, it, expect } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories';
import {
  chaptersReplannedBy,
  lastWrittenChapterNumber,
  nextPendingChapterStage,
  resolveChapterStageStates,
  resolveFrontierChapterNumber,
  resolveRunStart,
} from '../continuousStartPlan';

/**
 * Старт прогона считается **от факта текста**, а не от того, какая глава открыта.
 *
 * Прежний баг: при написанной первой главе и цели «5 глав» прогон начинался с
 * главы 1 и шёл 1–4 — глава 5 не появлялась, а готовая глава переписывалась.
 * Здесь держатся три вещи: фронтир, размер прогона «до финала» и арифметика
 * `resolveRunPlan` от нового старта (нет ложного расширения книги).
 */
function bookWith(written: number[], target: number) {
  return makeBook({
    chapters: [1, 2, 3, 4].map(number =>
      makeChapter({
        number,
        title: `Глава ${number}`,
        plan: `План главы ${number}.`,
        content: written.includes(number) ? `Текст главы ${number}.` : '',
      })
    ),
    generationConfig: {
      steps: ['plan', 'text', 'world'],
      targetChapterCount: target,
      pauseBetweenChapters: true,
    },
  });
}

/** Книга с полным контуром этапов: план, текст, критика, ревизия, мир. */
function stagedBook(chapters: ReturnType<typeof makeChapter>[], target: number) {
  return makeBook({
    chapters,
    bibleUpdatedAt: 500,
    generationConfig: {
      steps: ['plan', 'text', 'critique', 'revision', 'world'],
      targetChapterCount: target,
      pauseBetweenChapters: true,
    },
  });
}

/** Глава, у которой все этапы полного контура закрыты. */
function completeChapter(number: number) {
  return makeChapter({
    number,
    title: `Глава ${number}`,
    plan: `План главы ${number}.`,
    content: `Текст главы ${number}.`,
    contentUpdatedAt: 100,
    stageMarks: {
      analysis: { critic: 200 },
      revision: { reviser: 200 },
    },
  });
}

describe('фронтир книги', () => {
  it('номер последней главы с текстом', () => {
    expect(lastWrittenChapterNumber(bookWith([1, 2], 5))).toBe(2);
  });

  it('в книге без текста фронтир — первая глава', () => {
    expect(resolveFrontierChapterNumber(bookWith([], 5))).toBe(1);
  });

  it('дырка в середине закрывается: фронтир — первая глава без текста', () => {
    // Главы 1 и 3 написаны, 2 пустая — прогон начинается со 2. Раньше фронтир
    // считался как «последняя написанная + 1» (4), и пустая глава не была бы
    // написана никогда. План главы 3 прогон пересоберёт — об этом предупреждает
    // `chaptersReplannedBy` до старта.
    expect(resolveFrontierChapterNumber(bookWith([1, 3], 5))).toBe(2);
  });

  it('все главы написаны — следующая за последней', () => {
    expect(resolveFrontierChapterNumber(bookWith([1, 2, 3, 4], 5))).toBe(5);
  });

  it('готовые авторские главы без следов прогона не переписываются по умолчанию', () => {
    const book = stagedBook(
      [
        makeChapter({ number: 1, plan: 'План 1.', content: 'Авторский текст 1.' }),
        makeChapter({ number: 2, plan: 'План 2.', content: 'Авторский текст 2.' }),
        makeChapter({ number: 3, plan: 'План 3.', content: '' }),
      ],
      5
    );
    expect(resolveFrontierChapterNumber(book)).toBe(3);
  });
});

describe('resolveRunStart', () => {
  it('активная глава уже с текстом → старт с первой главы без текста', () => {
    const book = bookWith([1], 5);
    const resolution = resolveRunStart(book, book.chapters[0].id);
    expect('plan' in resolution && resolution.plan.startNumber).toBe(2);
  });

  it('активная глава без текста → старт с неё', () => {
    const book = bookWith([1], 5);
    const resolution = resolveRunStart(book, book.chapters[1].id);
    expect('plan' in resolution && resolution.plan.startNumber).toBe(2);
  });

  it('явный номер из диалога важнее фронтира', () => {
    const book = bookWith([1], 5);
    const resolution = resolveRunStart(book, book.chapters[0].id, { startNumber: 1 });
    expect('plan' in resolution && resolution.plan.startNumber).toBe(1);
  });

  it('по умолчанию прогон идёт до финала: при одной написанной главе и цели 5 это 4 главы', () => {
    const book = bookWith([1], 5);
    const resolution = resolveRunStart(book, book.chapters[0].id);
    expect('plan' in resolution && resolution.plan.chaptersToGenerate).toBe(4);
    // Старт 2 + 4 главы = последняя 5: цель книги не меняется.
    expect('plan' in resolution && resolution.plan.runPlan.overrun).toBe(false);
    expect('plan' in resolution && resolution.plan.runPlan.extendTargetTo).toBeNull();
  });

  it('старт ниже фронтира при запросе сверх остатка не расширяет книгу', () => {
    // Старт 1 из 5 глав при цели 5: последняя глава 5 — это ровно финал.
    const book = bookWith([1], 5);
    const resolution = resolveRunStart(book, book.chapters[0].id, {
      startNumber: 1,
      chaptersToGenerate: 5,
    });
    expect('plan' in resolution && resolution.plan.runPlan.overrun).toBe(false);
  });

  it('размер прогона больше остатка не выходит за цель книги', () => {
    const book = bookWith([1], 5);
    const resolution = resolveRunStart(book, book.chapters[0].id, { chaptersToGenerate: 6 });
    expect('plan' in resolution && resolution.plan.startNumber).toBe(2);
    // Старт 2 + цель 5 → не больше 4 глав; цель книги не расширяется.
    expect('plan' in resolution && resolution.plan.chaptersToGenerate).toBe(4);
    expect('plan' in resolution && resolution.plan.runPlan.overrun).toBe(false);
    expect('plan' in resolution && resolution.plan.runPlan.extendTargetTo).toBeNull();
  });

  it('завершённая книга с достигнутой целью не перезапускается', () => {
    const book = stagedBook([
      completeChapter(1),
      completeChapter(2),
      completeChapter(3),
      completeChapter(4),
      completeChapter(5),
    ], 5);
    const resolution = resolveRunStart(book, book.chapters[0].id);
    expect('error' in resolution).toBe(true);
    expect('error' in resolution && resolution.error).toContain('Цель книги');
  });

  it('глава с незавершённой Критикой/Ревизией не пропускается ради следующей пустой', () => {
    // Глава 1 пройдена целиком, глава 2 имеет текст, но ревизия не закрыта,
    // глава 3 пустая. Старт должен идти с главы 2, а не с первой пустой (3).
    const book = stagedBook(
      [
        completeChapter(1),
        makeChapter({
          number: 2,
          title: 'Глава 2',
          plan: 'План 2.',
          content: 'Готовый текст главы 2.',
          contentUpdatedAt: 100,
          stageMarks: { analysis: { critic: 200 } },
        }),
        makeChapter({ number: 3, title: 'Глава 3', plan: 'План 3.', content: '' }),
      ],
      5
    );
    book.bibleUpdatedAt = 500;

    expect(resolveFrontierChapterNumber(book)).toBe(2);
    const resolution = resolveRunStart(book, book.chapters[2].id);
    expect('plan' in resolution && resolution.plan.startNumber).toBe(2);
    expect('plan' in resolution && resolution.plan.chaptersToGenerate).toBe(4);
  });

  it('незавершённый этап уже написанной главы — первый в очереди', () => {
    const chapter = makeChapter({
      number: 1,
      content: 'Текст главы.',
      contentUpdatedAt: 100,
      stageMarks: { analysis: { critic: 200 } },
    });
    const book = stagedBook([chapter], 5);
    // Библия ещё не видела этот текст — «Мир» тоже незавершён.
    book.bibleUpdatedAt = 50;

    expect(
      resolveChapterStageStates(book, book.chapters[0]).map(item => [item.stage.kind, item.done])
    ).toEqual([
      ['plan', true],
      ['prose', true],
      ['analysis', true],
      ['revision', false],
      ['world', false],
    ]);
    expect(nextPendingChapterStage(book, book.chapters[0])?.kind).toBe('revision');
  });

  it('пустая глава возобновляется с первого незавершённого этапа «Текст»', () => {
    const chapter = makeChapter({ number: 1, plan: 'План.', content: '' });
    const book = stagedBook([chapter], 5);
    expect(nextPendingChapterStage(book, chapter)?.kind).toBe('prose');
  });

  it('даже явный диапазон с полностью завершёнными главами не запускает прогон заново', () => {
    const book = stagedBook([completeChapter(1), completeChapter(2)], 5);
    const resolution = resolveRunStart(book, book.chapters[0].id, {
      startNumber: 1,
      chaptersToGenerate: 2,
    });
    expect('error' in resolution).toBe(true);
    expect('error' in resolution && resolution.error).toContain('не перезапускается');
  });

  it('нельзя создать главу сверх цели даже явным диапазоном', () => {
    const book = bookWith([], 2);
    const resolution = resolveRunStart(book, null, { startNumber: 3 });
    expect('error' in resolution).toBe(true);
    expect('error' in resolution && resolution.error).toContain('Цель книги');
  });

  it('готовые планы вне цели не попадают в план прогона', () => {
    const book = bookWith([1], 2);
    const resolution = resolveRunStart(book, book.chapters[0].id, {
      chapterPlans: [
        { number: 2, plan: 'Нужный план' },
        { number: 3, plan: 'Лишняя глава' },
      ],
    });
    expect('plan' in resolution && resolution.plan.chapterPlans).toEqual([
      { number: 2, plan: 'Нужный план' },
    ]);
  });

  it('без выбранной прозы прогон не стартует: иначе «Готово» на пустых главах', () => {
    const book = bookWith([], 5);
    const resolution = resolveRunStart(book, null, { stageIds: ['plan'] });
    expect('error' in resolution).toBe(true);
    expect('error' in resolution && resolution.error).toContain('Текст');
  });
});

/**
 * Старт ниже фронтира раньше был только серой подсказкой. `chaptersReplannedBy`
 * — единственный ответ на вопрос «что потеряю, если начну с написанной главы»:
 * план такой главы заменяется, текст остаётся. Список читают и подсказка, и
 * подтверждение, поэтому пустые главы в него попадать не должны.
 */
describe('chaptersReplannedBy', () => {
  it('пустые главы диапазона в список не попадают', () => {
    const book = bookWith([1, 2], 5);
    expect(chaptersReplannedBy(book, 1, 3)).toEqual([
      { number: 1, title: 'Глава 1', words: 3 },
      { number: 2, title: 'Глава 2', words: 3 },
    ]);
  });

  it('в диапазон попадают только главы внутри него', () => {
    const book = bookWith([1, 2, 3], 5);
    expect(chaptersReplannedBy(book, 3, 1).map(chapter => chapter.number)).toEqual([3]);
  });

  it('без написанного текста список пуст', () => {
    expect(chaptersReplannedBy(bookWith([], 5), 1, 4)).toEqual([]);
  });

  it('у главы без названия подпись — номер, а не пустая строка', () => {
    const book = bookWith([1], 5);
    book.chapters[0].title = '   ';
    expect(chaptersReplannedBy(book, 1, 1)).toEqual([
      { number: 1, title: 'Глава 1', words: 3 },
    ]);
  });
});
