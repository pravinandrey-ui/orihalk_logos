import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  libraryFingerprint,
  markWorkspaceCopy,
  readWorkspaceCopyMarker,
  upToDateWorkspaceCopy,
} from '../workspaceCopyMarker';
import { STORAGE_KEYS } from '../storageKeys';
import { setString } from '../localStore';
import type { WorkspaceCopyInfo } from '../workspaceCopies';
import { stubWebStorage } from '../../test/helpers/storage';

/**
 * Отметка суточной копии: неизменённую библиотеку на старте не переписываем,
 * но любое изменение книг (или исчезновение файла) снимает отметку.
 */

const COPY: WorkspaceCopyInfo = {
  name: 'пространство-2026-12-07.json',
  at: Date.parse('2026-12-07T00:00:00'),
  bytes: 100,
};

beforeEach(() => {
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('отметка суточной копии', () => {
  it('отпечаток библиотеки меняется вместе с индексом книг', () => {
    const before = libraryFingerprint();
    setString(STORAGE_KEYS.booksIndex, JSON.stringify([{ id: 'book-1', title: 'Книга' }]));

    expect(libraryFingerprint()).not.toBe(before);
    expect(libraryFingerprint()).toBe(libraryFingerprint());
  });

  it('актуальная отметка: файл есть и библиотека не менялась', () => {
    markWorkspaceCopy(COPY.name, libraryFingerprint());

    expect(readWorkspaceCopyMarker()).toMatchObject({ name: COPY.name });
    expect(upToDateWorkspaceCopy([COPY])).toEqual(COPY);
  });

  it('изменение библиотеки требует новой копии', () => {
    markWorkspaceCopy(COPY.name, libraryFingerprint());
    setString(STORAGE_KEYS.booksIndex, JSON.stringify([{ id: 'book-2', title: 'Другая' }]));

    expect(upToDateWorkspaceCopy([COPY])).toBeNull();
  });

  it('удалённый файл не считается актуальной копией', () => {
    markWorkspaceCopy(COPY.name, libraryFingerprint());

    expect(upToDateWorkspaceCopy([])).toBeNull();
  });

  it('битая отметка не ломает старт', () => {
    setString(STORAGE_KEYS.workspaceCopyStamp, '{не json');

    expect(readWorkspaceCopyMarker()).toBeNull();
    expect(upToDateWorkspaceCopy([COPY])).toBeNull();
  });
});
