import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useBookStore } from '../../stores/useBookStore';
import {
  computeBibleFreshness,
  isChapterActualized,
  shouldAskBibleFreshness,
} from '../../hooks/useBibleFreshness';
import type { Pipeline } from '../../types/pipeline';
import { makeBook, makeChapter, makePipeline, makeStage } from '../../test/factories';
import { actualizeBible } from '../bibleActualization';
import type { ExtractedEntityDiff } from '../../types/agent';
import type { Book, Chapter } from '../../types/book';

// Раннер не должен ходить в сеть: Хранитель мира мокается, сжатие не запускается.
vi.mock('../../agents/runner', () => ({
  runEntityExtractor: vi.fn(),
  runBibleCompactor: vi.fn(),
}));

import { runEntityExtractor } from '../../agents/runner';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/** Пустой дифф — валидный успешный ответ Хранителя мира («изменений нет»). */
function emptyDiff(): ExtractedEntityDiff {
  return {
    summaryOfEvents: 'Герой осматривает комнату.',
    emotionalScore: 2,
    charactersToCreate: [],
    charactersToUpdate: [],
    locationsToCreate: [],
    locationsToUpdate: [],
    itemsToCreate: [],
    itemsToUpdate: [],
    plotLinesToCreate: [],
    plotLinesToUpdate: [],
  };
}

describe('actualizeBible: запись идёт через useBookStore', () => {
  it('продвигает маркер Библии и применяет сущности в активную книгу', async () => {
    const created = useBookStore.getState().createNewBook('Тестовая', 'Фэнтези', 'Идея');
    const chapterId = created.chapters[0].id;
    useBookStore.getState().updateChapterContent(chapterId, 'Ивар входит в зал и замечает Миру.');

    const diff = emptyDiff();
    diff.charactersToCreate = [
      {
        name: 'Ивар',
        description: 'Гость с севера.',
        status: 'active',
        inventory: [],
        canonFacts: [],
        details: '',
        importance: 'main',
        sourceQuote: '',
      },
    ];
    vi.mocked(runEntityExtractor).mockResolvedValue(diff);

    // Книгу передаём из живого стора: он единственный путь чтения документа.
    // Главу передаём явно, чтобы не зависеть от совпадения меток времени в одном мс.
    const book = useBookStore.getState().currentBook!;
    const result = await actualizeBible(book, [book.chapters[0]]);

    expect(result.updated).toBe(1);
    expect(runEntityExtractor).toHaveBeenCalledTimes(1);

    const after = useBookStore.getState().currentBook!;
    expect(after.bibleActualizedThroughChapter).toBe(1);
    expect(after.entities.characters.map(c => c.name)).toEqual(['Ивар']);
    expect(after.chapters[0].entitiesChanged).toHaveLength(1);

    // Провенанс: глава считается актуализированной, шаг «Мир» может закрыться.
    expect(isChapterActualized(after, after.chapters[0])).toBe(true);
  });

  it('пустой дифф тоже закрывает главу (шаг «Мир» не зависит от entitiesChanged)', async () => {
    const created = useBookStore.getState().createNewBook('Тестовая', 'Фэнтези', 'Идея');
    const chapterId = created.chapters[0].id;
    useBookStore.getState().updateChapterContent(chapterId, 'Тихая сцена без новых сущностей.');
    vi.mocked(runEntityExtractor).mockResolvedValue(emptyDiff());

    const book = useBookStore.getState().currentBook!;
    const result = await actualizeBible(book, [book.chapters[0]]);

    expect(result.updated).toBe(1);
    const after = useBookStore.getState().currentBook!;
    expect(after.chapters[0].entitiesChanged).toEqual([]);
    expect(after.bibleActualizedThroughChapter).toBe(1);
    expect(isChapterActualized(after, after.chapters[0])).toBe(true);
  });

  it('не гоняет Хранителя мира по пустым главам', async () => {
    useBookStore.getState().createNewBook('Пустая', 'Фэнтези', 'Идея');

    const result = await actualizeBible(useBookStore.getState().currentBook!);

    expect(result.updated).toBe(0);
    expect(runEntityExtractor).not.toHaveBeenCalled();
  });
});

/**
 * «Разметка ≠ правка текста» на уровне книги: расставленные акценты не делают
 * Библию отстающей. Проверка идёт через стор — так же, как это делает редактор,
 * потому что свежесть читает `contentUpdatedAt`, а его пишет только запись текста.
 */
describe('свежесть Библии и правка разметки', () => {
  /** Две записи не должны попасть в одну миллисекунду: версия текста — время. */
  const tick = (ms = 8) => new Promise(resolve => setTimeout(resolve, ms));

  it('только разметка не поднимает «Библия отстаёт», а правка слова поднимает', async () => {
    const created = useBookStore.getState().createNewBook('Разметка', 'Фэнтези', 'Идея');
    const chapterId = created.chapters[0].id;

    useBookStore.getState().updateChapterContent(chapterId, 'Ивар входит в зал.');
    await tick();
    useBookStore.getState().touchBibleUpdatedAt();
    expect(computeBibleFreshness(useBookStore.getState().currentBook).isStale).toBe(false);

    await tick();
    useBookStore.getState().updateChapterContent(chapterId, '**Ивар** входит в *зал*.');
    expect(computeBibleFreshness(useBookStore.getState().currentBook).isStale).toBe(false);
    expect(useBookStore.getState().currentBook!.chapters[0].content).toContain('**Ивар**');

    await tick();
    useBookStore.getState().updateChapterContent(chapterId, 'Ивар выходит из зала.');
    expect(computeBibleFreshness(useBookStore.getState().currentBook).isStale).toBe(true);
  });
});

describe('isChapterActualized', () => {
  const chapter = (over: Partial<Chapter> = {}) =>
    ({
      id: 'ch',
      number: 1,
      title: 'Глава',
      content: 'Текст главы',
      contentUpdatedAt: 100,
      ...over,
    }) as Chapter;

  const book = (over: Partial<Book> = {}) =>
    ({ id: 'book', bibleUpdatedAt: 200, ...over }) as Book;

  it('без книги, главы или текста глава не считается учтённой', () => {
    expect(isChapterActualized(null, chapter())).toBe(false);
    expect(isChapterActualized(book(), null)).toBe(false);
    expect(isChapterActualized(book(), chapter({ content: '   ' }))).toBe(false);
  });

  it('текст новее Библии — глава ещё не учтена', () => {
    expect(
      isChapterActualized(book({ bibleUpdatedAt: 50 }), chapter({ contentUpdatedAt: 100 }))
    ).toBe(false);
  });

  it('маркер Библии ниже номера главы — глава ещё не учтена', () => {
    expect(
      isChapterActualized(
        book({ bibleActualizedThroughChapter: 1 }),
        chapter({ number: 3, contentUpdatedAt: 100 })
      )
    ).toBe(false);
    expect(
      isChapterActualized(
        book({ bibleActualizedThroughChapter: 3 }),
        chapter({ number: 3, contentUpdatedAt: 100 })
      )
    ).toBe(true);
  });

  it('список id важнее номера: переставленная глава не становится учтённой', () => {
    const movedDown = chapter({ id: 'moved', number: 1, contentUpdatedAt: 100 });
    // Номерной маркер сказал бы «1 ≤ 3 — учтена», но в списке её нет.
    expect(
      isChapterActualized(
        book({ bibleActualizedThroughChapter: 3, bibleActualizedChapterIds: ['other'] }),
        movedDown
      )
    ).toBe(false);
    expect(
      isChapterActualized(
        book({ bibleActualizedThroughChapter: 3, bibleActualizedChapterIds: ['moved'] }),
        movedDown
      )
    ).toBe(true);
  });

  it('у старых книг без маркера решает только время', () => {
    expect(isChapterActualized(book(), chapter({ number: 7, contentUpdatedAt: 200 }))).toBe(true);
  });
});

/**
 * Правило «модалка свежести не открывается, если в пайплайне есть «Мир»».
 *
 * Разрыв закроет Хранитель, а полоса прогона уже показывает чипс «Библия
 * отстаёт от текста». Предикат общий для pre-flight и для проверки после записи
 * текста, поэтому закрепляем его здесь: путь «Переписать по выбранным» ревизии
 * свежести не спрашивает вовсе, и правило не должно откатиться.
 */
describe('shouldAskBibleFreshness', () => {
  /** Устаревшая Библия: текст главы новее метки обновления. */
  const staleBook = (pipeline: Pipeline) =>
    makeBook({
      bibleUpdatedAt: 50,
      chapters: [makeChapter({ content: 'Текст главы', contentUpdatedAt: 100 })],
      pipeline,
    });

  const world = makeStage({ agentId: 'continuityChecker', kind: 'world', label: 'Мир', icon: 'globe' });

  it('false, когда «Мир» есть в пайплайне: Хранитель закроет разрыв', () => {
    expect(shouldAskBibleFreshness(staleBook(makePipeline({ stages: [makeStage(), world] })))).toBe(
      false
    );
  });

  it('true, когда «Мира» в пайплайне нет', () => {
    expect(shouldAskBibleFreshness(staleBook(makePipeline({ stages: [makeStage()] })))).toBe(true);
  });

  it('false, когда Библия свежая: спрашивать не о чем', () => {
    const fresh = makeBook({
      bibleUpdatedAt: 200,
      chapters: [makeChapter({ content: 'Текст', contentUpdatedAt: 100 })],
      pipeline: makePipeline({ stages: [makeStage()] }),
    });

    expect(shouldAskBibleFreshness(fresh)).toBe(false);
  });
});
