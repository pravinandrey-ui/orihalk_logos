import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeBook, makeChapter } from '../../test/factories';
import type { PipelineStage } from '../../types/pipeline';

beforeEach(() => {
  vi.resetModules();
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const PLAN_STAGE = { id: 'plan', agentId: 'outliner', kind: 'plan' } as PipelineStage;
const TEXT_STAGE = { id: 'text', agentId: 'writer', kind: 'prose' } as PipelineStage;

/**
 * Свежие модули хука и стора в одном графе.
 *
 * `vi.resetModules()` в `beforeEach` пересоздаёт стор, а статический импорт хука
 * остался бы привязанным к прошлому экземпляру — тест работал бы с одним стором,
 * а проверял другой. Поэтому оба модуля импортируются здесь, после сброса.
 */
async function setup() {
  const { useBookStore } = await import('../../stores/useBookStore');
  const { askIdeasForChapter } = await import('../continuousIdeas');
  const book = makeBook({
    id: 'book-pause',
    chapters: [
      makeChapter({
        id: 'c1',
        number: 1,
        content: 'Маяк погас.',
        continuationSuggestions: ['Осмотреть подвал', 'Найти дневник'],
      }),
      makeChapter({ id: 'c2', number: 2 }),
    ],
  });
  useBookStore.setState({ currentBook: book });
  return { store: useBookStore, ask: askIdeasForChapter };
}

/**
 * Пауза «Идеи в работу» — решение «спрашивать или нет» и запись выбора.
 *
 * Здесь проверяется именно развилка прогона: без этапа «План» спрашивать
 * нечего, при «передавать все» — не спрашиваем, «Стоп» на паузе гасит прогон,
 * а выбор пользователя уходит в главу-источник.
 */
describe('askIdeasForChapter', () => {
  it('спрашивает и запоминает выбор в главе-источнике', async () => {
    const { store, ask } = await setup();
    let asked: string[] | null = null;

    const outcome = await ask({
      targetChapterNumber: 2,
      stages: [PLAN_STAGE, TEXT_STAGE],
      passAll: false,
      stopped: () => false,
      setPending: info => {
        asked = info?.ideas ?? null;
      },
      setStatus: () => {},
      waitForChoice: async () => ({ ideas: ['Найти дневник'], passAll: false }),
    });

    expect(asked).toEqual(['Осмотреть подвал', 'Найти дневник']);
    expect(outcome).toEqual({ proceed: true, passAll: false });
    expect(store.getState().currentBook!.chapters[0].ideasInWork).toEqual(['Найти дневник']);
  });

  it('без этапа «План» паузы нет — идеям некуда попасть', async () => {
    const { store, ask } = await setup();
    let asked = false;

    const outcome = await ask({
      targetChapterNumber: 2,
      stages: [TEXT_STAGE],
      passAll: false,
      stopped: () => false,
      setPending: () => {
        asked = true;
      },
      setStatus: () => {},
      waitForChoice: async () => ({ ideas: [], passAll: false }),
    });

    expect(asked).toBe(false);
    expect(outcome.proceed).toBe(true);
    expect(store.getState().currentBook!.chapters[0].ideasInWork).toBeUndefined();
  });

  it('«передавать все» пишет все идеи источника без вопроса', async () => {
    const { store, ask } = await setup();
    let asked = false;

    const outcome = await ask({
      targetChapterNumber: 2,
      stages: [PLAN_STAGE],
      passAll: true,
      stopped: () => false,
      setPending: () => {
        asked = true;
      },
      setStatus: () => {},
      waitForChoice: async () => null,
    });

    expect(asked).toBe(false);
    expect(outcome).toEqual({ proceed: true, passAll: true });
    expect(store.getState().currentBook!.chapters[0].ideasInWork).toEqual([
      'Осмотреть подвал',
      'Найти дневник',
    ]);
  });

  it('«Стоп» на паузе гасит прогон и ничего не записывает', async () => {
    const { store, ask } = await setup();

    const outcome = await ask({
      targetChapterNumber: 2,
      stages: [PLAN_STAGE],
      passAll: false,
      stopped: () => true,
      setPending: () => {},
      setStatus: () => {},
      waitForChoice: async () => null,
    });

    expect(outcome.proceed).toBe(false);
    expect(store.getState().currentBook!.chapters[0].ideasInWork).toBeUndefined();
  });
});
