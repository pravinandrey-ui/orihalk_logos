import { describe, it, expect, beforeEach } from 'vitest';
import { useBookStore } from '../useBookStore';
import { getBookById } from '../../utils/storage';
import { stubWebStorage } from '../../test/helpers/storage';

// Окружение (localStorage/sessionStorage + их сброс) — общий хелпер: см.
// `src/test/setup.ts` и `src/test/helpers/storage.ts`.
beforeEach(() => {
  stubWebStorage();
});

describe('useBookStore: быстрый старт', () => {
  it('создаёт книгу с пустой первой главой и авторским режимом без мастера', () => {
    const book = useBookStore.getState().createQuickBook('Тихий порт');

    expect(book.title).toBe('Тихий порт');
    expect(book.form).toBe('novel');
    expect(book.chapters).toHaveLength(1);
    expect(book.chapters[0].title).toBe('Глава 1');
    expect(book.chapters[0].plan).toBe('');
    expect(book.chapters[0].content).toBe('');
    expect(book.generationConfig?.steps).toEqual(['world']);
    expect(useBookStore.getState().activeChapterId).toBe(book.chapters[0].id);
    expect(getBookById(book.id)?.chapters[0].id).toBe(book.chapters[0].id);
  });

  it('сохраняет выбранный авторский тип при быстром старте', () => {
    const book = useBookStore.getState().createQuickBook('Повесть', 'novella');

    expect(book.form).toBe('novella');
    expect(book.kind).toBe('book');
  });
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
describe('useBookStore: история изменений персонажей', () => {
  it('фиксирует внешность, возраст, характер, положение и локацию', () => {
    useBookStore.getState().createNewBook('Хроника героя', 'Проза', 'Идея');
    const character = useBookStore.getState().addCharacter({
      name: 'Ивар',
      description: 'Моряк.',
      status: 'active',
    });

    useBookStore.getState().updateCharacter({
      ...character,
      appearance: 'Седой, со шрамом',
      age: 41,
      personality: 'Упрямый',
      position: 'Капитан',
      location: 'Порт',
      status: 'lost',
    });

    const history = useBookStore.getState().currentBook?.characterHistory ?? [];
    expect(history).toHaveLength(1);
    expect(history[0].characterId).toBe(character.id);
    expect(history[0].source).toBe('manual');
    expect(history[0].changes.map(change => change.field).sort()).toEqual([
      'age',
      'appearance',
      'location',
      'personality',
      'position',
      'status',
    ]);
    expect(history[0].changes.find(change => change.field === 'appearance')).toEqual({
      field: 'appearance',
      before: '',
      after: 'Седой, со шрамом',
    });
  });
});

describe('useBookStore: варианты сцены', () => {
  it('сохраняет, редактирует, применяет и удаляет вариант без копии главы', () => {
    useBookStore
      .getState()
      .createNewBook('Варианты', 'Проза', 'Идея');
    const chapterId = useBookStore.getState().currentBook!.chapters[0].id;
    useBookStore
      .getState()
      .updateChapterContent(chapterId, 'Первая сцена.\n\n* * *\n\nВторая сцена.');

    const added = useBookStore.getState().addSceneVariant(chapterId, 0);
    expect(added.ok).toBe(true);
    expect(added.variantId).toBeTruthy();
    expect(useBookStore.getState().currentBook!.chapters).toHaveLength(1);
    expect(
      useBookStore.getState().currentBook!.chapters[0].sceneVariants?.[0][0].text
    ).toBe('Первая сцена.');

    const edited = useBookStore.getState().updateSceneVariant(
      chapterId,
      0,
      added.variantId!,
      { title: 'Тихий финал', text: 'Первая сцена — тихо.' }
    );
    expect(edited.ok).toBe(true);
    expect(
      useBookStore.getState().currentBook!.chapters[0].sceneVariants?.[0][0].title
    ).toBe('Тихий финал');

    const applied = useBookStore.getState().applySceneVariant(
      chapterId,
      0,
      added.variantId!
    );
    expect(applied.ok).toBe(true);
    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.content).toBe('Первая сцена — тихо.\n\n* * *\n\nВторая сцена.');
    expect(chapter.contentHistory[0]?.description).toContain('Применён вариант сцены 1');

    const removed = useBookStore.getState().deleteSceneVariant(
      chapterId,
      0,
      added.variantId!
    );
    expect(removed.ok).toBe(true);
    expect(useBookStore.getState().currentBook!.chapters[0].sceneVariants).toBeUndefined();
  });

  it('ограничивает сцену восемью вариантами и не пускает разрыв сцены внутрь', () => {
    useBookStore.getState().createNewBook('Лимит', 'Проза', 'Идея');
    const chapterId = useBookStore.getState().currentBook!.chapters[0].id;
    const ids: string[] = [];
    for (let index = 0; index < 8; index += 1) {
      useBookStore
        .getState()
        .updateChapterContent(chapterId, `Текст ${index}.\n\n* * *\n\nВторая.`);
      const result = useBookStore.getState().addSceneVariant(chapterId, 0);
      expect(result.ok).toBe(true);
      ids.push(result.variantId!);
    }
    useBookStore.getState().updateChapterContent(chapterId, 'Ещё один.\n\n* * *\n\nВторая.');
    const overflow = useBookStore.getState().addSceneVariant(chapterId, 0);
    expect(overflow.ok).toBe(false);
    expect(overflow.error).toContain('8');

    const bad = useBookStore.getState().updateSceneVariant(chapterId, 0, ids[0], {
      text: 'До\n\n* * *\n\nПосле',
    });
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain('* * *');
  });
});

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
