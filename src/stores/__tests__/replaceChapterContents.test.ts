import { beforeEach, describe, expect, it } from 'vitest';
import { useBookStore } from '../useBookStore';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
  useBookStore.getState().createNewBook('Замена', 'Мистика', 'Идея');
});

describe('replaceChapterContents', () => {
  it('пишет несколько глав одним сохранением', () => {
    const book = useBookStore.getState().currentBook!;
    const first = book.chapters[0];
    const second = { ...first, id: 'ch-2', number: 2, title: 'Глава 2' };
    useBookStore.setState({ currentBook: { ...book, chapters: [first, second] } });

    useBookStore.getState().replaceChapterContents([
      { chapterId: first.id, content: 'Новый первый.' },
      { chapterId: second.id, content: 'Новый второй.' },
    ]);

    const chapters = useBookStore.getState().currentBook!.chapters;
    expect(chapters[0].content).toBe('Новый первый.');
    expect(chapters[1].content).toBe('Новый второй.');
  });
});
