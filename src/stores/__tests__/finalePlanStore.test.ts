import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Book, Chapter } from '../../types/book';
import { PlotLine } from '../../types/entities';
import { FinalePlanResult } from '../../types/finale';
import { useBookStore } from '../useBookStore';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeBook } from '../../test/factories';

beforeEach(() => {
  vi.resetModules();
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Глава с планом и (опционально) текстом. */
function chapter(id: string, number: number, plan = '', content = ''): Chapter {
  return {
    id,
    number,
    title: `Глава ${number}`,
    plan,
    content,
    entitiesChanged: [],
    contentHistory: [],
    wordCount: content.length,
  };
}

/** Сюжетная линия: в тестах важны только имя и статус. */
function plotLine(name: string, status: PlotLine['status'] = 'planned'): PlotLine {
  return {
    id: `plot-${name}`,
    name,
    description: '',
    status,
    arc: '',
    importance: 'main',
    canonFacts: [],
    details: [],
  } as unknown as PlotLine;
}

/** План завершения: по умолчанию просит закрыть «Главный конфликт» в главе 3. */
function plan(overrides?: Partial<FinalePlanResult>): FinalePlanResult {
  return {
    mode: 'closed',
    completeness: 50,
    verdict: 'Половина линий открыта.',
    suggestions: [],
    threads: [
      {
        name: 'Главный конфликт',
        status: 'in_progress',
        verdict: 'to_close',
        resolutionChapter: 3,
        note: '',
      },
    ],
    chapters: [],
    chapterCountDelta: 0,
    ...overrides,
  };
}

/** Книга в сторе: текущая книга с заданными главами и одной открытой линией. */
function seedBook(chapters: Chapter[]): Book {
  const book = useBookStore.getState().createNewBook('Книга', 'Проза', 'Идея') as Book;
  const seeded = makeBook({
    ...book,
    chapters,
    entities: { ...book.entities, plotLines: [plotLine('Главный конфликт', 'in_progress')] },
  });
  useBookStore.setState({ currentBook: seeded });
  return seeded;
}

describe('useBookStore: финализация', () => {
  it('updateFinaleConfig сливает патч, не теряя прошлые поля', () => {
    seedBook([chapter('c1', 1)]);
    const store = useBookStore.getState();

    store.updateFinaleConfig({ mode: 'hybrid', maxOpenThreads: 2 });
    store.updateFinaleConfig({ autoFinalize: false });

    const config = useBookStore.getState().currentBook?.finaleConfig;
    expect(config).toEqual({ mode: 'hybrid', maxOpenThreads: 2, autoFinalize: false });
  });

  it('applyFinalePlan обновляет план главы и добавляет новую, не трогая факт закрытия', () => {
    seedBook([chapter('c1', 1), chapter('c2', 2, 'Старый план.')]);
    const finalePlan = plan({
      chapterCountDelta: 1,
      chapters: [
        { number: 2, title: 'Ловушка', plan: 'Герой принимает вызов.', closes: [], kind: 'changed' },
        {
          number: 3,
          title: 'Развязка',
          plan: 'Конфликт разрешён.',
          closes: ['Главный конфликт'],
          kind: 'new',
        },
      ],
    });

    useBookStore.getState().applyFinalePlan(finalePlan);

    const book = useBookStore.getState().currentBook!;
    expect(book.chapters.map(c => c.number)).toEqual([1, 2, 3]);
    expect(book.chapters[1].title).toBe('Ловушка');
    expect(book.chapters[1].plan).toBe('Герой принимает вызов.');
    expect(book.chapters[2].title).toBe('Развязка');
    expect(book.chapters[2].content).toBe('');
    // План — не факт: Библия не меняется, главу закрытия запишет Хранитель мира.
    expect(book.entities.plotLines[0].status).toBe('in_progress');
    expect(book.entities.plotLines[0].resolutionChapter).toBeUndefined();
    expect(book.finaleConfig?.mode).toBe('closed');
    expect(book.finaleConfig?.lastPlan).toEqual(finalePlan);
    // Ранний сигнал больше не нужен: план уже вшит.
    expect(book.finaleConfig?.earlyPlanDone).toBe(true);
  });

  it('applyFinalePlan сохраняет план с итоговыми номерами глав', () => {
    seedBook([chapter('c1', 1), chapter('c2', 2)]);
    const finalePlan = plan({
      chapters: [
        { number: 2, title: 'Ловушка', plan: 'Вызов принят.', closes: [], kind: 'changed' },
        { number: 3, title: 'Развязка', plan: 'Конфликт разрешён.', closes: ['Главный конфликт'], kind: 'new' },
      ],
    });

    useBookStore.getState().applyFinalePlan(finalePlan);

    const book = useBookStore.getState().currentBook!;
    const planned = book.finaleConfig?.lastPlan?.chapters || [];
    expect(planned.map(c => c.number)).toEqual([2, 3]);
    // Номер плана совпадает с номером существующей главы: блок промпта не уедет.
    expect(book.chapters.find(c => c.number === 3)?.title).toBe('Развязка');
  });

  it('applyFinalePlan сохраняет нумерацию глав непрерывной', () => {
    seedBook([chapter('c1', 1), chapter('c2', 2), chapter('c3', 3), chapter('c4', 4)]);

    useBookStore.getState().applyFinalePlan(
      plan({
        chapters: [
          { number: 2, title: 'Переписанная', plan: 'Новый план.', closes: [], kind: 'changed' },
        ],
      })
    );

    const book = useBookStore.getState().currentBook!;
    expect(book.chapters.map(c => c.number)).toEqual([1, 2, 3, 4]);
    expect(book.chapters[1].title).toBe('Переписанная');
  });

  it('applyFinalePlan с targetChapterCount сокращает только пустые главы', () => {
    seedBook([
      chapter('c1', 1),
      chapter('c2', 2),
      chapter('c3', 3),
      chapter('c4', 4, 'План 4', 'Написанный текст'),
    ]);

    useBookStore.getState().applyFinalePlan(plan({ chapterCountDelta: -2 }), {
      targetChapterCount: 2,
    });

    const book = useBookStore.getState().currentBook!;
    // Глава 3 (пустая) удалена, глава 4 с текстом сохранена и перенумерована.
    expect(book.chapters.map(c => c.number)).toEqual([1, 2, 3]);
    expect(book.chapters[2].content).toBe('Написанный текст');
  });

  it('applyFinalePlan с applyChapterChanges: false не трогает главы', () => {
    seedBook([chapter('c1', 1), chapter('c2', 2)]);

    useBookStore.getState().applyFinalePlan(
      plan({
        chapters: [{ number: 3, title: 'Развязка', plan: 'Финал.', closes: [], kind: 'new' }],
      }),
      { applyChapterChanges: false }
    );

    const book = useBookStore.getState().currentBook!;
    expect(book.chapters.map(c => c.number)).toEqual([1, 2]);
    // План без применения глав не выдумывает факт закрытия.
    expect(book.entities.plotLines[0].resolutionChapter).toBeUndefined();
  });

  it('markPlotLinesAsHook оставляет линию крючком с причиной, без главы закрытия', () => {
    seedBook([chapter('c1', 1), chapter('c2', 2), chapter('c3', 3)]);

    useBookStore.getState().markPlotLinesAsHook(['Главный конфликт'], 'Завязка для второй книги');

    const line = useBookStore.getState().currentBook!.entities.plotLines[0];
    expect(line.status).toBe('abandoned');
    expect(line.resolutionSummary).toBe('Завязка для второй книги');
    // Развязки в тексте не было — главы закрытия нет.
    expect(line.resolutionChapter).toBeUndefined();
  });

  it('markPlotLinesAsHook игнорирует неизвестные имена', () => {
    seedBook([chapter('c1', 1), chapter('c2', 2), chapter('c3', 3)]);

    useBookStore.getState().markPlotLinesAsHook(['Нет такой линии'], 'крючок');

    const line = useBookStore.getState().currentBook!.entities.plotLines[0];
    expect(line.status).toBe('in_progress');
    expect(line.resolutionChapter).toBeUndefined();
  });

  it('markPlotLinesAsHook не переписывает уже закрытую текстом линию', () => {
    const book = seedBook([chapter('c1', 1)]);
    useBookStore.setState({
      currentBook: makeBook({
        ...book,
        entities: {
          ...book.entities,
          plotLines: [
            {
              ...plotLine('Главный конфликт', 'resolved'),
              resolutionChapter: 1,
              resolutionSummary: 'Развязка в тексте.',
            },
          ],
        },
      }),
    });

    useBookStore.getState().markPlotLinesAsHook(['Главный конфликт'], 'крючок');

    const line = useBookStore.getState().currentBook!.entities.plotLines[0];
    expect(line.status).toBe('resolved');
    expect(line.resolutionSummary).toBe('Развязка в тексте.');
  });
});
