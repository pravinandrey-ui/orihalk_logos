import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeBook, makeChapter } from '../../test/factories';

beforeEach(() => {
  vi.resetModules();
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function setup() {
  const { useBookStore } = await import('../useBookStore');
  const book = makeBook({
    id: 'book-ideas',
    chapters: [
      makeChapter({
        id: 'c1',
        number: 1,
        continuationSuggestions: ['Осмотреть подвал', 'Найти дневник'],
      }),
      makeChapter({ id: 'c2', number: 2 }),
    ],
  });
  useBookStore.setState({ currentBook: book });
  return useBookStore;
}

/**
 * «Идеи в работу» — факт главы-источника (`Chapter.ideasInWork`).
 *
 * Пишется только `recordIdeasInWork`: одна нормализация (`utils/chapterIdeas`),
 * пустой выбор снимает поле, соседние главы не трогаются.
 */
describe('recordIdeasInWork', () => {
  it('запоминает выбранные идеи с нормализацией и без повторов', async () => {
    const store = await setup();

    store.getState().recordIdeasInWork('c1', ['1. Осмотреть подвал', 'Осмотреть подвал', '  ']);

    expect(store.getState().currentBook!.chapters[0].ideasInWork).toEqual(['Осмотреть подвал']);
  });

  it('пустой выбор снимает поле целиком', async () => {
    const store = await setup();
    store.getState().recordIdeasInWork('c1', ['Найти дневник']);
    expect(store.getState().currentBook!.chapters[0].ideasInWork).toEqual(['Найти дневник']);

    store.getState().recordIdeasInWork('c1', []);

    expect(store.getState().currentBook!.chapters[0].ideasInWork).toBeUndefined();
  });

  it('не трогает другие главы и их идеи', async () => {
    const store = await setup();

    store.getState().recordIdeasInWork('c2', ['Вернуть письмо']);

    const [first, second] = store.getState().currentBook!.chapters;
    expect(first.ideasInWork).toBeUndefined();
    expect(first.continuationSuggestions).toEqual(['Осмотреть подвал', 'Найти дневник']);
    expect(second.ideasInWork).toEqual(['Вернуть письмо']);
  });
});

/**
 * Паспорт главы перезаписывает подсказки целиком, поэтому старый `ideasInWork`
 * не должен переживать смену набора: иначе планировщик получал бы идеи из
 * прошлой версии паспорта.
 */
describe('согласование ideasInWork с паспортом', () => {
  it('снимает идею, которой больше нет в новых подсказках', async () => {
    const store = await setup();
    store.getState().recordIdeasInWork('c1', ['Найти дневник']);

    store.getState().updateChapterSummaryAndSuggestions('c1', 'Итог главы.', ['Открыть дверь']);

    const chapter = store.getState().currentBook!.chapters[0];
    expect(chapter.continuationSuggestions).toEqual(['Открыть дверь']);
    expect(chapter.ideasInWork).toBeUndefined();
  });

  it('оставляет идею, которая осталась в новом наборе', async () => {
    const store = await setup();
    store.getState().recordIdeasInWork('c1', ['Осмотреть подвал', 'Найти дневник']);

    store.getState().updateChapterSummaryAndSuggestions('c1', 'Итог главы.', [
      'Найти дневник',
      'Проверить чердак',
    ]);

    expect(store.getState().currentBook!.chapters[0].ideasInWork).toEqual(['Найти дневник']);
  });

  it('сохраняет выбор, если паспорт не изменился', async () => {
    const store = await setup();
    store.getState().recordIdeasInWork('c1', ['Найти дневник']);

    store.getState().updateChapterSummaryAndSuggestions('c1', 'Новый итог.', [
      'Осмотреть подвал',
      'Найти дневник',
    ]);

    expect(store.getState().currentBook!.chapters[0].ideasInWork).toEqual(['Найти дневник']);
  });

  it('не трогает выбор при обновлении только итога', async () => {
    const store = await setup();
    store.getState().recordIdeasInWork('c1', ['Найти дневник']);

    store.getState().updateChapterSummaryAndSuggestions('c1', 'Новый итог.');

    expect(store.getState().currentBook!.chapters[0].ideasInWork).toEqual(['Найти дневник']);
  });

  it('учитывает идеи автора как источник для «в работе»', async () => {
    const store = await setup();
    const [first] = store.getState().currentBook!.chapters;
    store.getState().addAuthorIdea(first.id, 'Своя идея');
    store.getState().recordIdeasInWork('c1', ['Своя идея']);

    store.getState().updateChapterSummaryAndSuggestions('c1', 'Итог.', ['Новая идея модели']);

    expect(store.getState().currentBook!.chapters[0].ideasInWork).toEqual(['Своя идея']);
  });

  it('согласует выбор и при записи текста с новыми подсказками', async () => {
    const store = await setup();
    store.getState().recordIdeasInWork('c1', ['Найти дневник']);

    store.getState().updateChapterContent(
      'c1',
      'Обновлённый текст главы.',
      false,
      undefined,
      'Новый итог.',
      ['Открыть дверь']
    );

    const chapter = store.getState().currentBook!.chapters[0];
    expect(chapter.continuationSuggestions).toEqual(['Открыть дверь']);
    expect(chapter.ideasInWork).toBeUndefined();
  });
});
