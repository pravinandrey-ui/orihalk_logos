import { describe, it, expect } from 'vitest';
import { Book, Chapter } from '../../types/book';
import { PlotLine } from '../../types/entities';
import { FinalePlanResult } from '../../types/finale';
import { makeBook, makeChapter } from '../../test/factories/book';
import {
  buildFinaleContext,
  buildFinalePlanBlock,
  buildFinaleRoadBlock,
  plannedClosureChapter,
} from '../finalePromptBlocks';
import { buildEntitySections } from '../contextEntitySections';

/** Глава с текстом: «написано» считается по непустому содержанию. */
function chapter(number: number, content = 'Текст главы.'): Chapter {
  return makeChapter({ number, title: `Глава ${number}`, content });
}

function plotLine(name: string, status: PlotLine['status'], extra: Partial<PlotLine> = {}): PlotLine {
  return {
    id: `plot-${name}`,
    name,
    description: `Суть линии «${name}».`,
    status,
    importance: 'main',
    canonFacts: [],
    details: '',
    ...extra,
  };
}

/** План завершения: глава 3 закрывает «Главный конфликт». */
function lastPlan(): FinalePlanResult {
  return {
    mode: 'closed',
    completeness: 40,
    verdict: 'Часть линий открыта.',
    suggestions: [],
    threads: [],
    chapters: [
      { number: 2, title: 'Ловушка', plan: 'Герой идёт в ловушку.', closes: [], kind: 'changed' },
      {
        number: 3,
        title: 'Развязка',
        plan: 'Герой отдаёт артефакт и снимает конфликт.',
        closes: ['Главный конфликт'],
        kind: 'new',
      },
      { number: 4, title: 'Эпилог', plan: 'Тихая сцена после бури.', closes: [], kind: 'new' },
    ],
    chapterCountDelta: 2,
  };
}

function bookWithPlan(): Book {
  return makeBook({
    generationConfig: { targetChapterCount: 4 } as Book['generationConfig'],
    chapters: [chapter(1), chapter(2), chapter(3, '')],
    entities: {
      characters: [],
      locations: [],
      items: [],
      plotLines: [plotLine('Главный конфликт', 'in_progress')],
    },
    finaleConfig: { mode: 'closed', lastPlan: lastPlan() },
  });
}

describe('plannedClosureChapter', () => {
  it('находит главу закрытия из плана по имени линии', () => {
    expect(plannedClosureChapter(bookWithPlan(), 'главный конфликт')).toBe(3);
    expect(plannedClosureChapter(bookWithPlan(), 'Не назначена')).toBeUndefined();
  });

  it('без плана не выдумывает главу', () => {
    expect(plannedClosureChapter(makeBook({}), 'Главный конфликт')).toBeUndefined();
  });
});

describe('buildFinalePlanBlock', () => {
  it('пуст без вшитого плана (промпт не обрастает пустым заголовком)', () => {
    expect(buildFinalePlanBlock(makeBook({}), 3)).toBe('');
  });

  it('для назначенной главы называет линии и суть закрытия', () => {
    const block = buildFinalePlanBlock(bookWithPlan(), 3);

    expect(block).toContain('[ПЛАН ЗАВЕРШЕНИЯ]');
    expect(block).toContain('Эта глава должна закрыть линии: «Главный конфликт»');
    expect(block).toContain('Герой отдаёт артефакт и снимает конфликт.');
    expect(block).toContain('Расписание закрытий: глава 3 — Главный конфликт');
    expect(block).toContain('не переноси закрытие на другие главы');
  });

  it('для главы без назначения запрещает закрывать раньше срока', () => {
    const block = buildFinalePlanBlock(bookWithPlan(), 2);
    expect(block).toContain('Эта глава не назначена для закрытия арок');
  });
});

describe('buildFinaleRoadBlock', () => {
  it('называет открытые основные линии, не повторяя расписание закрытий', () => {
    const block = buildFinaleRoadBlock(bookWithPlan(), 3);

    expect(block).toContain('[ДВИЖЕНИЕ К ФИНАЛУ]');
    expect(block).toContain('Открытые основные линии (1): «Главный конфликт»');
    // Расписание и обязательство главы живут в [ПЛАН ЗАВЕРШЕНИЯ] — не дублируем.
    expect(block).not.toContain('Эта глава закрывает линии');
    expect(block).not.toContain('по плану — глава');
  });

  it('закрытые линии приходят секцией контекста, а не вторым абзацем блока', () => {
    const book = makeBook({
      generationConfig: { targetChapterCount: 5 } as Book['generationConfig'],
      chapters: [chapter(1), chapter(2)],
      entities: {
        characters: [],
        locations: [],
        items: [],
        plotLines: [
          plotLine('Главный конфликт', 'resolved', {
            resolutionChapter: 1,
            resolutionSummary: 'Артефакт уничтожен.',
          }),
        ],
      },
    });

    const block = buildFinaleRoadBlock(book, 2);
    expect(block).not.toContain('Уже закрытые линии');
    // Единственный источник запрета «не переигрывай» — секция контекста Библии.
    expect(buildEntitySections(book.entities, 400).closedPlotLinesSection).toContain(
      'Артефакт уничтожен.'
    );
  });
});

describe('buildFinaleContext', () => {
  it('даёт финализатору план оставшихся глав и «как закрыта» у закрытых', () => {
    const book = makeBook({
      generationConfig: { targetChapterCount: 4 } as Book['generationConfig'],
      chapters: [chapter(1)],
      entities: {
        characters: [],
        locations: [],
        items: [],
        plotLines: [
          plotLine('Старая арка', 'resolved', {
            resolutionChapter: 1,
            resolutionSummary: 'Развязка в первой главе.',
          }),
          plotLine('Главный конфликт', 'in_progress'),
        ],
      },
      finaleConfig: { mode: 'closed', lastPlan: lastPlan() },
    });

    const context = buildFinaleContext(book);

    expect(context).toContain('[ПЛАН ОСТАВШИХСЯ ГЛАВ]');
    expect(context).toContain('Глава 2 «Ловушка»');
    expect(context).toContain('закрывает: Главный конфликт');
    expect(context).toContain('как закрыта: Развязка в первой главе.');
    expect(context).toContain('закрытие запланировано в главе 3');
  });

  it('в последнем томе серии требует закрыть сквозные линии здесь', () => {
    const book = makeBook({
      entities: {
        characters: [],
        locations: [],
        items: [],
        plotLines: [plotLine('Сквозная арка', 'in_progress', { scope: 'series' })],
      },
    });

    const context = buildFinaleContext(book, {
      seriesId: 's',
      position: 2,
      total: 2,
      isFinalVolume: true,
      openSeriesArcs: ['Сквозная арка'],
    });

    expect(context).toContain('последний том серии');
    expect(context).toContain('закрыть в этом последнем томе');
  });

  it('в нефинальном томе оставляет сквозные линии следующему тому', () => {
    const book = makeBook({
      entities: {
        characters: [],
        locations: [],
        items: [],
        plotLines: [plotLine('Сквозная арка', 'in_progress', { scope: 'series' })],
      },
    });

    const context = buildFinaleContext(book, {
      seriesId: 's',
      position: 1,
      total: 2,
      isFinalVolume: false,
      nextTitle: 'Том второй',
      openSeriesArcs: ['Сквозная арка'],
    });

    expect(context).toContain('том 1 из 2');
    expect(context).toContain('оставить открытыми до финала серии');
  });
});
