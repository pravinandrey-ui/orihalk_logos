import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Полный бэкап: отказ записи книги не должен ни создать половинку проекта,
 * ни переписать настройки/Библиотеку. Раньше неудачная книга молча
 * пропускалась, и импорт рапортовал об успехе.
 */
vi.mock('../storage', async importOriginal => {
  const actual = await importOriginal<typeof import('../storage')>();
  return { ...actual, saveBookToStorage: vi.fn(actual.saveBookToStorage) };
});

import { getBookList, saveBookToStorage } from '../storage';
import { importWorkspaceJson } from '../workspaceTransfer';
import { WORKSPACE_BACKUP_FORMAT, WORKSPACE_BACKUP_VERSION } from '../backupFormats';
import { DEFAULT_PIPELINE_ID } from '../../types/pipeline';
import { stubWebStorage } from '../../test/helpers/storage';
import { AGENTS, BOOK } from '../../test/factories/backup';
import { makeBook } from '../../test/factories';
import { useLibraryStore } from '../../stores/useLibraryStore';

const SECOND = makeBook({ id: 'book-2', title: 'Вторая книга' });

function envelope(books: unknown[] = [BOOK]): string {
  return JSON.stringify({
    format: WORKSPACE_BACKUP_FORMAT,
    version: WORKSPACE_BACKUP_VERSION,
    exportedAt: 1,
    books,
    agents: AGENTS,
    pipelines: { pipelines: [], activePresetId: DEFAULT_PIPELINE_ID },
    library: {},
    stats: {},
  });
}

beforeEach(() => {
  stubWebStorage();
  vi.mocked(saveBookToStorage).mockReset();
  vi.mocked(saveBookToStorage).mockImplementation(
    () => ({ success: true, deferred: false }) as never
  );
  useLibraryStore.setState(state => ({
    ...state,
    overlay: { ...state.overlay, customGenres: ['Свой жанр до импорта'] },
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('importWorkspaceJson: отказ записи', () => {
  it('сообщает об ошибке и не оставляет частично импортированные книги', () => {
    vi.mocked(saveBookToStorage).mockImplementation(book => {
      // Первая книга легла, вторая — нет.
      return book.id === SECOND.id
        ? ({ success: false, error: 'нет места на диске' } as never)
        : ({ success: true, deferred: false } as never);
    });

    const result = importWorkspaceJson(envelope([BOOK, SECOND]));

    expect(result.success).toBe(false);
    expect(result.error).toContain('нет места на диске');
    expect(getBookList()).toHaveLength(0);
    // Остальные части бэкапа не применяются при сбое книг.
    expect(useLibraryStore.getState().overlay.customGenres).toEqual(['Свой жанр до импорта']);
  });

  it('при успешной записи не меняет прежнее поведение', () => {
    const result = importWorkspaceJson(envelope([BOOK]));
    expect(result.success).toBe(true);
    expect(result.summary).toContain('1 книга');
    expect(saveBookToStorage).toHaveBeenCalledTimes(1);
    // Раз книга записана, Библиотека бэкапа применяется как раньше.
    expect(useLibraryStore.getState().overlay.customGenres).toEqual([]);
  });
});
