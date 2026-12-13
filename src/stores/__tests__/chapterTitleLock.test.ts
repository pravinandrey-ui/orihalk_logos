import { beforeEach, describe, expect, it } from 'vitest';
import { useBookStore } from '../useBookStore';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
});

describe('useBookStore: авторский заголовок', () => {
  it('Plan/World не перезаписывают авторское название', () => {
    const book = useBookStore.getState().createNewBook('Названия', 'Фэнтези', 'Идея');
    const chapterId = book.chapters[0].id;

    useBookStore.getState().updateChapterTitle(chapterId, 'Своё название', { source: 'author' });
    useBookStore.getState().updateChapterTitle(chapterId, 'Чужое название', { source: 'ai' });

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.title).toBe('Своё название');
    expect(chapter.titleLocked).toBe(true);
  });

  it('автор может переписать даже зафиксированное название', () => {
    const book = useBookStore.getState().createNewBook('Названия', 'Фэнтези', 'Идея');
    const chapterId = book.chapters[0].id;

    useBookStore.getState().updateChapterTitle(chapterId, 'Первое', { source: 'author' });
    useBookStore.getState().updateChapterTitle(chapterId, 'Второе', { source: 'author' });

    expect(useBookStore.getState().currentBook!.chapters[0].title).toBe('Второе');
  });
});
