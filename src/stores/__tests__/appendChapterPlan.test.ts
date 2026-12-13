import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Chapter } from '../../types/book';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeBook } from '../../test/factories';

beforeEach(() => {
  vi.resetModules();
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function chapter(id: string, number: number, plan: string): Chapter {
  return {
    id,
    number,
    title: `Глава ${number}`,
    plan,
    content: '',
    entitiesChanged: [],
    contentHistory: [],
    wordCount: 0,
  };
}

async function setup(plan = '') {
  const { useBookStore } = await import('../useBookStore');
  const book = makeBook({
    id: 'book-1',
    title: 'Книга',
    genre: 'Проза',
    synopsis: '',
    chapters: [chapter('c1', 1, plan), chapter('c2', 2, '')],
    createdAt: 0,
    updatedAt: 0,
  });
  useBookStore.setState({ currentBook: book });
  return useBookStore;
}

describe('appendChapterPlan', () => {
  it('appends to an empty plan without a leading separator', async () => {
    const store = await setup('');
    store.getState().appendChapterPlan('c1', 'Ориентир из идей Writer:\nСхватка с тенью.');

    const plan = store.getState().currentBook!.chapters[0].plan;
    expect(plan).toBe('Ориентир из идей Writer:\nСхватка с тенью.');
  });

  it('appends to a non-empty plan with a blank-line separator and does not clobber it', async () => {
    const store = await setup('Исходный план');
    store.getState().appendChapterPlan('c1', 'Ориентир');

    expect(store.getState().currentBook!.chapters[0].plan).toBe('Исходный план\n\nОриентир');
  });

  it('trims the incoming block and ignores empty blocks', async () => {
    const store = await setup('База');

    store.getState().appendChapterPlan('c1', '   ');
    expect(store.getState().currentBook!.chapters[0].plan).toBe('База');

    store.getState().appendChapterPlan('c1', '  Второй блок  ');
    expect(store.getState().currentBook!.chapters[0].plan).toBe('База\n\nВторой блок');
  });

  it('merges a repeated «Задачи в работу» block instead of duplicating it', async () => {
    const store = await setup('Свободный план');
    const block = 'Задачи в работу:\n1. Уехать.\n2. Вернуться.';

    store.getState().appendChapterPlan('c1', block);
    store.getState().appendChapterPlan('c1', 'Задачи в работу:\n1. Вернуться.\n2. Позвонить.');

    const plan = store.getState().currentBook!.chapters[0].plan;
    expect(plan.match(/Задачи в работу/g)).toHaveLength(1);
    expect(plan).toContain('Свободный план');
    expect(plan).toContain('1. Уехать.');
    expect(plan).toContain('3. Позвонить.');
  });

  it('only touches the target chapter', async () => {
    const store = await setup('План первой');
    store.getState().appendChapterPlan('c2', 'Задачи');

    expect(store.getState().currentBook!.chapters[0].plan).toBe('План первой');
    expect(store.getState().currentBook!.chapters[1].plan).toBe('Задачи');
  });
});
