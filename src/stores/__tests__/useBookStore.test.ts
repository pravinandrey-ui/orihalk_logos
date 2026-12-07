import { describe, it, expect, beforeEach } from 'vitest';
import { useBookStore } from '../useBookStore';
import { getBookById } from '../../utils/storage';
import { stubWebStorage } from '../../test/helpers/storage';

// Окружение (localStorage/sessionStorage + их сброс) — общий хелпер: см.
// `src/test/setup.ts` и `src/test/helpers/storage.ts`.
beforeEach(() => {
  stubWebStorage();
});

describe('useBookStore: скрытие брифа замысла', () => {
  it('персистит отметку скрытия в книгу (per-book)', () => {
    const book = useBookStore.getState().createNewBook('Тестовая', 'Фэнтези', 'Идея книги');
    useBookStore.getState().setCreativeBrief({ conflict: 'Месть за отца.' });

    useBookStore.getState().setCreativeBriefDismissed(true);
    expect(useBookStore.getState().currentBook?.creativeBriefDismissed).toBe(true);
    expect(getBookById(book.id)?.creativeBriefDismissed).toBe(true);

    useBookStore.getState().setCreativeBriefDismissed(false);
    expect(useBookStore.getState().currentBook?.creativeBriefDismissed).toBeUndefined();
    expect(getBookById(book.id)?.creativeBriefDismissed).toBeUndefined();
  });

  it('новый разбор брифа снимает отметку скрытия', () => {
    useBookStore.getState().createNewBook('Тестовая', 'Фэнтези', 'Идея книги');
    useBookStore.getState().setCreativeBrief({ conflict: 'Месть за отца.' });
    useBookStore.getState().setCreativeBriefDismissed(true);

    useBookStore.getState().setCreativeBrief({ conflict: 'Новый конфликт.' });
    expect(useBookStore.getState().currentBook?.creativeBrief).toEqual({
      conflict: 'Новый конфликт.',
    });
    expect(useBookStore.getState().currentBook?.creativeBriefDismissed).toBeUndefined();
  });

  it('без открытой книги экшены ничего не падают', () => {
    useBookStore.setState({ currentBook: null });
    expect(() => useBookStore.getState().setCreativeBriefDismissed(true)).not.toThrow();
    expect(() => useBookStore.getState().setCreativeBrief({ conflict: 'X' })).not.toThrow();
  });
});

/**
 * Нелинейный сюжет через стор: вариант создаётся, точка зрения пишется, номера
 * остаются проекцией графа. Книга без веток ведёт себя как раньше.
 */
describe('useBookStore: ветки и точка зрения', () => {
  beforeEach(() => {
    stubWebStorage();
  });

  it('вариант от главы добавляет ветку и перенумеровывает главы по графу', () => {
    const book = useBookStore.getState().createNewBook('Ветвление', 'Фэнтези', 'Идея');
    const firstChapterId = useBookStore.getState().currentBook!.chapters[0].id;
    useBookStore.getState().addChapter();
    useBookStore.getState().addChapterVariant(firstChapterId, 'Вариант: герой остаётся');

    const current = useBookStore.getState().currentBook!;
    expect(current.branches).toHaveLength(1);
    const variant = current.chapters.find(chapter => chapter.branchId);
    expect(variant?.title).toBe('Вариант: герой остаётся');
    // Номера — проекция: 1..N без повторов и дыр.
    expect(current.chapters.map(chapter => chapter.number).sort((a, b) => a - b)).toEqual(
      current.chapters.map((_, index) => index + 1)
    );
    expect(getBookById(book.id)?.branches).toHaveLength(1);
  });

  it('точка зрения пишется в книгу и снимается пустым значением', () => {
    useBookStore.getState().createNewBook('Фокал', 'Фэнтези', 'Идея');
    const chapterId = useBookStore.getState().currentBook!.chapters[0].id;

    useBookStore.getState().setChapterPov(chapterId, 'Ирис');
    expect(useBookStore.getState().currentBook!.chapters[0].pov).toBe('Ирис');

    useBookStore.getState().setChapterPov(chapterId, '');
    expect(useBookStore.getState().currentBook!.chapters[0].pov).toBeUndefined();
  });
});
