import { beforeEach, describe, expect, it } from 'vitest';
import { useBookStore } from '../useBookStore';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
  useBookStore.getState().createNewBook('Сцена', 'Мистика', 'Идея');
});

describe('updateChapterPlan: карточка сцены', () => {
  it('пишет план и карточку одним сохранением', () => {
    const state = useBookStore.getState();
    const chapterId = state.currentBook!.chapters[0].id;
    state.updateChapterPlan(chapterId, 'Новый план.', { goal: 'Цель', cost: 'Цена' });

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.plan).toBe('Новый план.');
    expect(chapter.scenePlan).toEqual({ goal: 'Цель', cost: 'Цена' });
  });

  it('без третьего аргумента карточку не трогает', () => {
    const state = useBookStore.getState();
    const chapterId = state.currentBook!.chapters[0].id;
    state.updateChapterPlan(chapterId, 'План 1.', { goal: 'Цель' });
    state.updateChapterPlan(chapterId, 'План 2.');

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.plan).toBe('План 2.');
    expect(chapter.scenePlan).toEqual({ goal: 'Цель' });
  });

  it('null снимает карточку', () => {
    const state = useBookStore.getState();
    const chapterId = state.currentBook!.chapters[0].id;
    state.updateChapterPlan(chapterId, 'План.', { goal: 'Цель' });
    state.updateChapterPlan(chapterId, 'План.', null);

    expect(useBookStore.getState().currentBook!.chapters[0].scenePlan).toBeUndefined();
  });
});
