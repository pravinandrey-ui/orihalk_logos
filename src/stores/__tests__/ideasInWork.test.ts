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
