import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WORKSPACE_TAB,
  patchWorkspaceSession,
  readWorkspaceSession,
  rememberWorkspaceSession,
  restoreTargetBook,
} from '../workspaceSession';
import { STORAGE_KEYS } from '../storageKeys';

/**
 * Рабочее место вкладки: два разных «продолжить».
 *
 * F5 — сессия жива (`sessionStorage`), возвращаем ту же вкладку, книгу и главу.
 * Новый запуск — сессии нет, начинаем с «Книг». Книга, удалённая в прошлой
 * сессии, — тоже «Книги», а не пустая рабочая зона с ошибкой.
 */
function fakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: key => data.get(key) ?? null,
    key: index => [...data.keys()][index] ?? null,
    removeItem: key => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  } as Storage;
}

function withSessionStorage(): void {
  vi.stubGlobal('sessionStorage', fakeStorage());
}

describe('readWorkspaceSession', () => {
  it('новый запуск: сессии нет — читать нечего', () => {
    withSessionStorage();
    expect(readWorkspaceSession()).toBeNull();
  });

  it('запомненное место переживает перезагрузку вкладки', () => {
    withSessionStorage();
    rememberWorkspaceSession({ tab: 'bible', bookId: 'book-1', chapterId: 'chapter-3' });
    expect(readWorkspaceSession()).toEqual({
      tab: 'bible',
      bookId: 'book-1',
      chapterId: 'chapter-3',
    });
  });

  it('запоминает раздел левой панели вместе с адресом', () => {
    withSessionStorage();
    rememberWorkspaceSession({
      tab: 'workspace',
      bookId: 'book-1',
      chapterId: 'chapter-2',
      sidebarView: 'ideas',
    });
    expect(readWorkspaceSession()?.sidebarView).toBe('ideas');
  });

  it('битая запись считается отсутствующей', () => {
    withSessionStorage();
    sessionStorage.setItem(STORAGE_KEYS.workspaceSession, 'не json');
    expect(readWorkspaceSession()).toBeNull();
  });

  it('запоминает открытую пару глав и дописывает её, не теряя адрес', () => {
    withSessionStorage();
    rememberWorkspaceSession({ tab: 'workspace', bookId: 'book-1', chapterId: 'chapter-1' });

    patchWorkspaceSession({
      compareOpen: true,
      compareChapterId: 'chapter-2',
      compareBookId: 'book-1',
    });

    expect(readWorkspaceSession()).toEqual({
      tab: 'workspace',
      bookId: 'book-1',
      chapterId: 'chapter-1',
      compareOpen: true,
      compareChapterId: 'chapter-2',
      compareBookId: 'book-1',
    });
  });

  it('patch без существующей сессии ничего не создаёт', () => {
    withSessionStorage();
    patchWorkspaceSession({ compareOpen: true, compareChapterId: 'chapter-2' });
    expect(readWorkspaceSession()).toBeNull();
  });

  it('запись без раздела не восстанавливает ничего', () => {
    withSessionStorage();
    sessionStorage.setItem(STORAGE_KEYS.workspaceSession, JSON.stringify({ bookId: 'book-1' }));
    expect(readWorkspaceSession()).toBeNull();
  });
});

describe('restoreTargetBook', () => {
  it('без сессии открывается «Книги»', () => {
    expect(restoreTargetBook(null, ['book-1'])).toEqual({
      tab: DEFAULT_WORKSPACE_TAB,
      bookId: null,
      chapterId: null,
    });
  });

  it('живая сессия возвращает ту же книгу и главу', () => {
    expect(
      restoreTargetBook(
        { tab: 'workspace', bookId: 'book-1', chapterId: 'chapter-2' },
        ['book-1', 'book-2']
      )
    ).toEqual({ tab: 'workspace', bookId: 'book-1', chapterId: 'chapter-2' });
  });

  it('книги больше нет — «Книги» без открытой книги и без ошибки', () => {
    expect(
      restoreTargetBook({ tab: 'workspace', bookId: 'book-9', chapterId: 'chapter-2' }, ['book-1'])
    ).toEqual({ tab: DEFAULT_WORKSPACE_TAB, bookId: null, chapterId: null });
  });

  it('сессия без книги запоминает только раздел', () => {
    expect(
      restoreTargetBook({ tab: 'projects', bookId: null, chapterId: 'chapter-2' }, [])
    ).toEqual({ tab: 'projects', bookId: null, chapterId: null });
  });
});
