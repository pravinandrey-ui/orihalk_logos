import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeBook } from '../../test/factories';
import type { WizardDraft, WizardDraftFields } from '../../types/wizardDraft';

/**
 * Книга-черновик мастера.
 *
 * Два правила, ради которых это отдельный слой: черновик не крадёт фокус (не
 * меняет `currentBook`) и завершение переиспользует ту же книгу, а не создаёт
 * вторую. Тест сторожит оба — иначе набор названия переключал бы открытую
 * книгу, а конец мастера плодил бы дубликаты в списке.
 */
beforeEach(() => {
  vi.resetModules();
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function fields(overrides: Partial<WizardDraftFields> = {}): WizardDraftFields {
  return {
    title: '',
    synopsis: '',
    kind: 'book',
    audience: {},
    style: { selectedGenres: ['детектив'], selectedAuthors: [], customToneInstructions: '' },
    briefRaw: '',
    creativeBrief: null,
    targetChapterCount: 5,
    outlineMode: 'agent',
    storyCount: 3,
    chaptersPerStory: 2,
    chapterWordRange: { min: 800, max: 1600 },
    defaultProvider: 'deepseek',
    fallbackProvider: 'none',
    tempPreset: 'balanced',
    steps: ['plan', 'text', 'world'],
    pauseBetweenChapters: true,
    generateStructure: true,
    startNow: false,
    adaptPrompts: false,
    refineSeedWithAi: false,
    promptSetOverride: null,
    customStages: [],
    stageModes: { plan: 'api', text: 'api', world: 'api', critique: 'api', revision: 'api' },
    stageModePreset: 'custom',
    ...overrides,
  };
}

function draft(overrides: Partial<WizardDraftFields> = {}): WizardDraft {
  return { version: 3, step: 2, savedAt: 1, fields: fields(overrides) };
}

async function setup() {
  const { useBookStore } = await import('../useBookStore');
  const openBook = makeBook({ id: 'open-book', title: 'Открытая книга' });
  useBookStore.setState({ currentBook: openBook, bookList: [] });
  return useBookStore;
}

describe('saveWizardDraft', () => {
  it('создаёт книгу-черновик с меткой «Мастер не завершён»', async () => {
    const store = await setup();
    const id = store.getState().saveWizardDraft(null, draft({ title: 'Тихий город' }));
    expect(id).toBeTruthy();

    const saved = store.getState().bookList.find(meta => meta.id === id);
    expect(saved?.title).toBe('Тихий город');
    expect(saved?.wizardDraft?.step).toBe(2);
  });

  it('не переключает открытую книгу — черновик пишется «без шума»', async () => {
    const store = await setup();
    const id = store.getState().saveWizardDraft(null, draft({ title: 'Тихий город' }));

    expect(store.getState().currentBook?.id).toBe('open-book');
    expect(id).not.toBe('open-book');
  });

  it('повторная запись обновляет тот же черновик, а не плодит новый', async () => {
    const store = await setup();
    const id = store.getState().saveWizardDraft(null, draft({ title: 'Тихий город' }));
    const again = store
      .getState()
      .saveWizardDraft(id, draft({ title: 'Тихий город', synopsis: 'Синопсис' }));

    expect(again).toBe(id);
    expect(store.getState().bookList.filter(meta => meta.wizardDraft)).toHaveLength(1);
    const saved = store.getState().bookList.find(meta => meta.id === id);
    expect(saved?.synopsis).toBe('Синопсис');
  });

  it('один черновик на сессию: пустой аргумент берёт книгу из стора', async () => {
    const store = await setup();
    const id = store.getState().saveWizardDraft(null, draft({ title: 'Тихий город' }));
    // Перемонтирование шага мастера: id в сторе, аргумент снова `null`.
    const again = store
      .getState()
      .saveWizardDraft(null, draft({ title: 'Тихий город', synopsis: 'Второй шаг' }));

    expect(again).toBe(id);
    expect(store.getState().bookList).toHaveLength(1);
  });

  it('безымянный ввод книгу не создаёт', async () => {
    const store = await setup();
    // Значимый, но «безымянный» ввод: жанр и объём без названия.
    const id = store.getState().saveWizardDraft(null, draft({ title: '   ' }));

    expect(id).toBeNull();
    expect(store.getState().bookList).toHaveLength(0);
  });

  it('уборка снимает только пустые черновики мастера', async () => {
    const store = await setup();
    const titled = store.getState().saveWizardDraft(null, draft({ title: 'Тихий город' }));
    // Пустой черновик прошлых сборок: ни названия, ни жанра, ни слов.
    store.setState({
      bookList: [
        ...store.getState().bookList,
        {
          id: 'empty-draft',
          title: 'Без названия',
          genre: '',
          synopsis: '',
          chapterCount: 1,
          totalWords: 0,
          totalChars: 0,
          hasSummaries: false,
          createdAt: 1,
          updatedAt: 1,
          wizardDraft: { step: 0, savedAt: 1 },
        },
      ],
    });

    expect(store.getState().deleteEmptyWizardDrafts()).toBe(1);
    expect(store.getState().bookList.map(meta => meta.id)).toEqual([titled]);
  });
});

describe('completeWizardDraft', () => {
  it('завершает ту же книгу, снимает метку и делает её текущей', async () => {
    const store = await setup();
    const id = store.getState().saveWizardDraft(null, draft({ title: 'Тихий город' }));
    if (!id) throw new Error('черновик не создан');

    const book = store.getState().completeWizardDraft(id, {
      title: 'Тихий город',
      genre: 'детектив',
      synopsis: 'Готовый синопсис',
      kind: 'book',
      styleConfig: { selectedAuthors: [], selectedGenres: ['детектив'] },
    });

    expect(book?.id).toBe(id);
    expect(book?.wizardDraft).toBeUndefined();
    expect(book?.synopsis).toBe('Готовый синопсис');
    expect(store.getState().currentBook?.id).toBe(id);
    // Вторая книга не появилась: в списке ровно один черновик — теперь завершённый.
    expect(store.getState().bookList).toHaveLength(1);
    expect(store.getState().bookList[0].wizardDraft).toBeUndefined();
  });

  it('удалённый черновик — `null`, вызывающий создаёт книгу обычным путём', async () => {
    const store = await setup();
    const result = store.getState().completeWizardDraft('нет-такой', {
      title: 'Книга',
      genre: 'проза',
      synopsis: '',
      kind: 'book',
    });
    expect(result).toBeNull();
  });
});
