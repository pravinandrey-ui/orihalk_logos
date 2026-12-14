import { describe, it, expect } from 'vitest';
import {
  assessFinaleDistance,
  buildDeterministicFinalePlan,
  collectOpenThreads,
  computeFinaleCompleteness,
  finaleCompletenessBasis,
  formatFinaleDistance,
  isFinaleWritten,
  isMainLine,
  normalizeFinalePlan,
  resolveFinaleConfig,
  resolveRunPlan,
  collectOpenThreadsByScope } from '../finaleControl';
import { buildFinaleRoadBlock } from '../finalePromptBlocks';
import { Book } from '../../types/book';
import { makeChapter } from '../../test/factories';
import { makeBook, plotLine } from './finaleControlFixtures';

describe('isMainLine', () => {
  it('считает основные линии основными, а minor/background — нет', () => {
    expect(isMainLine(plotLine('A', 'planned', 'main'))).toBe(true);
    expect(isMainLine(plotLine('B', 'planned', 'minor'))).toBe(false);
    expect(isMainLine(plotLine('C', 'planned', 'background'))).toBe(false);
  });
});

describe('collectOpenThreads', () => {
  it('делит открытые линии по важности и отбрасывает закрытые', () => {
    const book = makeBook({
      lines: [
        plotLine('Главный конфликт', 'in_progress', 'main'),
        plotLine('Побочная интрига', 'planned', 'minor'),
        plotLine('Фоновый слух', 'planned', 'background'),
        plotLine('Месть героя', 'resolved', 'main'),
        plotLine('Пропавший артефакт', 'abandoned', 'main'),
      ],
    });

    const open = collectOpenThreads(book);
    expect(open.all.map(l => l.name)).toEqual([
      'Главный конфликт',
      'Побочная интрига',
      'Фоновый слух',
    ]);
    expect(open.main.map(l => l.name)).toEqual(['Главный конфликт']);
    expect(open.minor.map(l => l.name)).toEqual(['Побочная интрига', 'Фоновый слух']);
  });
});

describe('computeFinaleCompleteness', () => {
  it('даёт 100% для закрытого финала, когда все линии закрыты', () => {
    const book = makeBook({
      lines: [plotLine('A', 'resolved', 'main'), plotLine('B', 'abandoned', 'minor')],
    });
    expect(computeFinaleCompleteness(book, 'closed', 0)).toBe(100);
  });

  it('снижает полноту при открытых линиях в закрытом финале', () => {
    const book = makeBook({
      lines: [
        plotLine('A', 'resolved', 'main'),
        plotLine('B', 'resolved', 'main'),
        plotLine('C', 'in_progress', 'main'),
        plotLine('D', 'planned', 'minor'),
      ],
    });
    // 2 из 4 закрыто.
    expect(computeFinaleCompleteness(book, 'closed', 0)).toBe(50);
  });

  it('учитывает допуск открытых крючков в гибридном финале', () => {
    const book = makeBook({
      lines: [
        plotLine('A', 'resolved', 'main'),
        plotLine('B', 'resolved', 'main'),
        plotLine('C', 'in_progress', 'minor'),
      ],
    });
    expect(computeFinaleCompleteness(book, 'closed', 0)).toBe(67);
    expect(computeFinaleCompleteness(book, 'hybrid', 1)).toBe(100);
  });

  it('без линий считает по написанным главам, а не даёт 100%', () => {
    // Раньше здесь возвращалось 100 %: на книге без единой главы «полнота
    // финала» читалась как «финал соответствует замыслу».
    expect(
      computeFinaleCompleteness(
        makeBook({ chapterCount: 10, writtenChapters: 0, targetChapterCount: 10 }),
        'closed',
        0
      )
    ).toBe(0);
    expect(
      computeFinaleCompleteness(
        makeBook({ chapterCount: 10, writtenChapters: 5, targetChapterCount: 10 }),
        'closed',
        0
      )
    ).toBe(50);
    expect(
      computeFinaleCompleteness(
        makeBook({ chapterCount: 10, writtenChapters: 10, targetChapterCount: 10 }),
        'closed',
        0
      )
    ).toBe(100);
  });

  it('называет основание полноты: линии или главы', () => {
    expect(finaleCompletenessBasis(makeBook({ lines: [plotLine('A', 'planned', 'main')] }))).toBe(
      'lines'
    );
    expect(finaleCompletenessBasis(makeBook({}))).toBe('chapters');
  });
});

describe('normalizeFinalePlan', () => {
  const basePlan = () => buildDeterministicFinalePlan(makeBook({}), 'closed', 0);

  it('отбрасывает «все главы написаны» на книге без единой написанной главы', () => {
    const book = makeBook({
      chapterCount: 32,
      writtenChapters: 0,
      targetChapterCount: 32,
      lines: [plotLine('Главный конфликт', 'in_progress', 'main')],
    });
    const plan = normalizeFinalePlan(
      book,
      {
        ...basePlan(),
        verdict: 'Все 32 главы уже написаны, план не требуется.',
      },
      'closed',
      0
    );

    expect(plan.verdict.startsWith('Написано 0 из 32')).toBe(true);
    expect(plan.verdict.toLowerCase()).not.toContain('уже написаны');
    expect(plan.verdict.toLowerCase()).not.toContain('план не требуется');
  });

  it('сохраняет вердикт модели, когда финал действительно написан', () => {
    const book = makeBook({ chapterCount: 3, writtenChapters: 3, targetChapterCount: 3 });
    const plan = normalizeFinalePlan(
      book,
      { ...basePlan(), verdict: 'Финал целостен: линии сведены.', chapters: [] },
      'closed',
      0
    );

    expect(plan.verdict).toBe('Финал целостен: линии сведены.');
    expect(plan.empty).toBeFalsy();
  });

  it('помечает пустой план при незаписанном финале', () => {
    const book = makeBook({
      chapterCount: 8,
      writtenChapters: 2,
      targetChapterCount: 8,
      lines: [plotLine('A', 'in_progress', 'main')],
    });
    const plan = normalizeFinalePlan(
      book,
      { ...basePlan(), chapters: [], chapterCountDelta: 0, suggestions: [] },
      'closed',
      0
    );

    expect(plan.empty).toBe(true);
    expect(plan.suggestions[0]).toContain('План не предложен');
  });

  it('клампит сокращение: цель не ниже написанного', () => {
    const book = makeBook({ chapterCount: 8, writtenChapters: 5, targetChapterCount: 8 });
    const plan = normalizeFinalePlan(
      book,
      { ...basePlan(), chapterCountDelta: -10 },
      'closed',
      0
    );

    // 8 глав в книге, 5 написаны: сократить можно максимум до 5.
    expect(plan.chapterCountDelta).toBe(-3);
  });

  it('пересчитывает полноту по факту книги, а не по ответу модели', () => {
    const book = makeBook({
      chapterCount: 10,
      writtenChapters: 0,
      targetChapterCount: 10,
      lines: [plotLine('A', 'resolved', 'main'), plotLine('B', 'planned', 'main')],
    });
    const plan = normalizeFinalePlan(
      book,
      { ...basePlan(), completeness: 100 },
      'closed',
      0
    );

    expect(plan.completeness).toBe(50);
  });
});

describe('assessFinaleDistance', () => {
  const distance = (book: Book) => assessFinaleDistance(book);

  it('до первой главы показывает весь путь до финала', () => {
    const result = distance(makeBook({ chapterCount: 12, writtenChapters: 0, targetChapterCount: 12 }));
    expect(result).toEqual({ target: 12, written: 0, remaining: 12, reached: false });
  });

  it('частично написанная книга показывает остаток', () => {
    const result = distance(makeBook({ chapterCount: 12, writtenChapters: 8, targetChapterCount: 12 }));
    expect(result).toEqual({ target: 12, written: 8, remaining: 4, reached: false });
  });

  it('финал написан — остаток 0 и reached', () => {
    const result = distance(makeBook({ chapterCount: 12, writtenChapters: 12, targetChapterCount: 12 }));
    expect(result.reached).toBe(true);
    expect(result.remaining).toBe(0);
  });

  it('написанных больше цели — остаток 0, reached', () => {
    const result = distance(makeBook({ chapterCount: 9, writtenChapters: 9, targetChapterCount: 7 }));
    expect(result.written).toBe(9);
    expect(result.remaining).toBe(0);
    expect(result.reached).toBe(true);
  });

  it('без generationConfig считает целью число глав книги', () => {
    const result = distance(makeBook({ chapterCount: 6, writtenChapters: 4, withoutConfig: true }));
    expect(result.target).toBe(6);
    expect(result.remaining).toBe(2);
  });

  it('планы без текста не приближают финал', () => {
    const result = distance(makeBook({ chapterCount: 10, writtenChapters: 3, targetChapterCount: 10 }));
    expect(result.written).toBe(3);
    expect(result.remaining).toBe(7);
  });
});

describe('formatFinaleDistance', () => {
  it('плюрализует остаток и финал', () => {
    expect(formatFinaleDistance({ target: 12, written: 11, remaining: 1, reached: false })).toBe(
      'До финала осталось 1 глава'
    );
    expect(formatFinaleDistance({ target: 12, written: 10, remaining: 2, reached: false })).toBe(
      'До финала осталось 2 главы'
    );
    expect(formatFinaleDistance({ target: 12, written: 7, remaining: 5, reached: false })).toBe(
      'До финала осталось 5 глав'
    );
    expect(formatFinaleDistance({ target: 12, written: 1, remaining: 11, reached: false })).toBe(
      'До финала осталось 11 глав'
    );
  });

  it('после финала говорит «Финал написан», а при перепробеге — «Финал пройден»', () => {
    expect(formatFinaleDistance({ target: 12, written: 12, remaining: 0, reached: true })).toBe(
      'Финал написан: 12 из 12 глав'
    );
    expect(formatFinaleDistance({ target: 7, written: 9, remaining: 0, reached: true })).toBe(
      'Финал пройден: 9 из 7 глав'
    );
  });
});

describe('resolveRunPlan', () => {
  it('не расширяет книгу, когда запрос укладывается в остаток', () => {
    const book = makeBook({ chapterCount: 12, writtenChapters: 8, targetChapterCount: 12 });
    const plan = resolveRunPlan(book, { startNumber: 9, chaptersToGenerate: 4 });

    expect(plan.remaining).toBe(4);
    expect(plan.overrun).toBe(false);
    expect(plan.extendTargetTo).toBeNull();
  });

  it('расширяет цель книги при превышении остатка', () => {
    const book = makeBook({ chapterCount: 12, writtenChapters: 8, targetChapterCount: 12 });
    const plan = resolveRunPlan(book, { startNumber: 9, chaptersToGenerate: 8 });

    expect(plan.overrun).toBe(true);
    expect(plan.extendTargetTo).toBe(16);
    expect(plan.target).toBe(12);
    expect(plan.requested).toBe(8);
  });

  it('не двигает цель, если прогон начинается раньше фронта и не доходит до финала', () => {
    const book = makeBook({ chapterCount: 12, writtenChapters: 8, targetChapterCount: 12 });
    const plan = resolveRunPlan(book, { startNumber: 3, chaptersToGenerate: 8 });

    expect(plan.overrun).toBe(false);
    expect(plan.extendTargetTo).toBeNull();
  });

  it('трактует нулевой запрос как одну главу', () => {
    const book = makeBook({ chapterCount: 12, writtenChapters: 8, targetChapterCount: 12 });
    expect(resolveRunPlan(book, { startNumber: 9, chaptersToGenerate: 0 }).requested).toBe(1);
  });
});

/**
 * Ветки не тянут финал. Это осознанное сужение: автор, отводящий варианты,
 * иначе бесконечно отодвигал бы собственный финал, а «написано глав» перестало
 * бы означать «написано глав истории».
 */
describe('варианты не двигают финал', () => {
  const variant = () =>
    makeChapter({ id: 'variant-1', number: 6, title: 'Вариант', content: 'Текст варианта', branchId: 'br1' });

  it('написанный вариант не приближает финал', () => {
    const book = makeBook({ chapterCount: 5, writtenChapters: 3, targetChapterCount: 5 });
    book.chapters.push(variant());

    const distance = assessFinaleDistance(book);
    expect(distance.written).toBe(3);
    expect(distance.target).toBe(5);
    expect(distance.reached).toBe(false);
  });

  it('без generationConfig цель считается по основной линии', () => {
    const book = makeBook({ chapterCount: 4, writtenChapters: 2, withoutConfig: true });
    book.chapters.push(variant());

    expect(assessFinaleDistance(book).target).toBe(4);
  });

  it('расстояние до финала не меняется от вариантов в resolveRunPlan', () => {
    const book = makeBook({ chapterCount: 5, writtenChapters: 3, targetChapterCount: 5 });
    book.chapters.push(variant());

    expect(resolveRunPlan(book, { startNumber: 4, chaptersToGenerate: 2 }).remaining).toBe(2);
  });
});

describe('isFinaleWritten', () => {
  it('гейт аудита: true только когда написанных глав не меньше цели', () => {
    expect(isFinaleWritten(makeBook({ chapterCount: 12, writtenChapters: 11 }))).toBe(false);
    expect(isFinaleWritten(makeBook({ chapterCount: 12, writtenChapters: 12 }))).toBe(true);
  });
});

describe('buildFinaleRoadBlock', () => {
  const lines = [plotLine('Главный конфликт', 'in_progress', 'main')];

  it('в середине книги говорит об остатке и запрещает развязку', () => {
    const book = makeBook({ lines, chapterCount: 12, writtenChapters: 4, targetChapterCount: 12 });
    const block = buildFinaleRoadBlock(book, 5);

    expect(block).toContain('[ДВИЖЕНИЕ К ФИНАЛУ]');
    expect(block).toContain('до финала осталось 8 глав');
    expect(block).toContain('не разрешай главную линию окончательно');
    expect(block).toContain('«Главный конфликт»');
  });

  it('у пред-финальной главы требует сведения конфликта к развязке', () => {
    const book = makeBook({ lines, chapterCount: 12, writtenChapters: 10, targetChapterCount: 12 });
    const block = buildFinaleRoadBlock(book, 11);

    expect(block).toContain('пред-финальная глава');
    expect(block).toContain('глава 12 закроет линии');
  });

  it('у финальной главы требует развязку', () => {
    const book = makeBook({ lines, chapterCount: 12, writtenChapters: 11, targetChapterCount: 12 });
    const block = buildFinaleRoadBlock(book, 12);

    expect(block).toContain('финальная глава книги');
    expect(block).toContain('развязку');
  });

  it('после написанного финала запрещает новые арки', () => {
    const book = makeBook({ lines, chapterCount: 13, writtenChapters: 12, targetChapterCount: 12 });
    const block = buildFinaleRoadBlock(book, 13);

    expect(block).toContain('Финал уже написан');
  });
});

describe('buildDeterministicFinalePlan', () => {
  it('оценивает линии и не предлагает глав, когда всё закрыто', () => {
    const book = makeBook({ lines: [plotLine('A', 'resolved', 'main')] });
    const plan = buildDeterministicFinalePlan(book, 'closed', 0);

    expect(plan.mode).toBe('closed');
    expect(plan.completeness).toBe(100);
    expect(plan.chapters).toEqual([]);
    expect(plan.chapterCountDelta).toBe(0);
    expect(plan.threads).toHaveLength(1);
    expect(plan.threads[0].verdict).toBe('resolved');
  });

  it('помечает открытые основные линии «к закрытию» и даёт рекомендации', () => {
    const book = makeBook({ lines: [plotLine('A', 'in_progress', 'main')] });
    const plan = buildDeterministicFinalePlan(book, 'closed', 0);

    expect(plan.threads[0].verdict).toBe('to_close');
    expect(plan.completeness).toBe(0);
    expect(plan.suggestions.length).toBeGreaterThan(0);
  });
});

describe('resolveFinaleConfig', () => {
  it('даёт дефолты для книги без finaleConfig', () => {
    const resolved = resolveFinaleConfig(makeBook({}));
    expect(resolved.mode).toBe('closed');
    expect(resolved.maxOpenThreads).toBe(1);
    expect(resolved.autoFinalize).toBe(true);
  });

  it('сохраняет заданный конфиг и явное выключение авто-контроля', () => {
    const resolved = resolveFinaleConfig(
      makeBook({ finaleConfig: { mode: 'open', maxOpenThreads: 3, autoFinalize: false } })
    );
    expect(resolved.mode).toBe('open');
    expect(resolved.maxOpenThreads).toBe(3);
    expect(resolved.autoFinalize).toBe(false);
  });
});

describe('collectOpenThreadsByScope', () => {
  it('разделяет локальные и сквозные линии', () => {
    const book = makeBook({
      lines: [
        plotLine('Локальная', 'in_progress', 'main'),
        plotLine('Сквозная', 'in_progress', 'main', { scope: 'series' }),
      ],
      chapterCount: 4,
      writtenChapters: 4,
      targetChapterCount: 4,
    });
    const { book: local, series } = collectOpenThreadsByScope(book);
    expect(local.all.map(line => line.name)).toEqual(['Локальная']);
    expect(series.all.map(line => line.name)).toEqual(['Сквозная']);
  });
});

/**
 * Сквозные арки серии — задел следующих томов, а не долг финала тома. Только
 * последний том серии подчиняет их режиму финала наравне с локальными линиями.
 */
describe('сквозные линии серии в финале тома', () => {
  const seriesContext = (isFinalVolume: boolean) => ({
    seriesId: 's',
    position: isFinalVolume ? 2 : 1,
    total: 2,
    isFinalVolume,
    openSeriesArcs: ['Сквозная арка'],
  });

  function bookWithScopes() {
    return makeBook({
      lines: [
        plotLine('Локальная', 'in_progress', 'main'),
        plotLine('Сквозная арка', 'in_progress', 'main', { scope: 'series' }),
      ],
    });
  }

  it('в нефинальном томе сквозная арка — intentionally_open и не входит в полноту', () => {
    const book = bookWithScopes();
    const plan = buildDeterministicFinalePlan(book, 'closed', 0, seriesContext(false));
    const seriesThread = plan.threads.find(thread => thread.name === 'Сквозная арка');

    expect(seriesThread?.verdict).toBe('intentionally_open');
    expect(plan.verdict).toContain('остаются открытыми');
    expect(computeFinaleCompleteness(book, 'closed', 0, seriesContext(false))).toBe(0);
  });

  it('в финальном томе сквозная арка — to_close и входит в полноту', () => {
    const book = makeBook({
      lines: [
        plotLine('Локальная', 'resolved', 'main'),
        plotLine('Сквозная арка', 'in_progress', 'main', { scope: 'series' }),
      ],
    });
    const plan = buildDeterministicFinalePlan(book, 'closed', 0, seriesContext(true));
    const seriesThread = plan.threads.find(thread => thread.name === 'Сквозная арка');

    expect(seriesThread?.verdict).toBe('to_close');
    expect(computeFinaleCompleteness(book, 'closed', 0, seriesContext(true))).toBe(50);
  });

  it('нормализация возвращает модель к правилу тома для сквозной арки', () => {
    const book = bookWithScopes();
    const plan = normalizeFinalePlan(
      book,
      {
        ...buildDeterministicFinalePlan(book, 'closed', 0),
        threads: [
          {
            name: 'Сквозная арка',
            status: 'in_progress',
            verdict: 'to_close',
            note: 'Модель не знала про серию.',
          },
        ],
      },
      'closed',
      0,
      seriesContext(false)
    );

    expect(plan.threads[0].verdict).toBe('intentionally_open');
  });

  it('в финальном томе при «closed» возвращает сквозную арку к закрытию', () => {
    const book = bookWithScopes();
    const plan = normalizeFinalePlan(
      book,
      {
        ...buildDeterministicFinalePlan(book, 'closed', 0),
        threads: [
          {
            name: 'Сквозная арка',
            status: 'in_progress',
            verdict: 'intentionally_open',
            note: 'Модель решила оставить крючок.',
          },
        ],
      },
      'closed',
      0,
      seriesContext(true)
    );

    expect(plan.threads[0].verdict).toBe('to_close');
  });
});
