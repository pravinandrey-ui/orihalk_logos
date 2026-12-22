import type { StoreApi } from 'zustand';
import type { Book } from '../types/book';
import type { SceneLink } from '../types/chapter';
import type { BookState } from './useBookStore';
import { showError, showSuccess } from '../utils/toast';
import { commitBook } from './commitBook';
import {
  moveSceneInBook,
  reorderScenesInBook,
  setSceneLinkInBook,
} from '../utils/worldBoard';

export interface WorldBoardActions {
  setSceneLink: (
    chapterId: string,
    sceneIndex: number,
    link: SceneLink | null
  ) => boolean;
  reorderScenes: (chapterId: string, fromIndex: number, toIndex: number) => boolean;
  /**
   * Перенести сцену внутри главы или между главами. `false` — невалидный адрес
   * или ошибка записи: книга остаётся в прежнем состоянии.
   */
  moveScene: (
    fromChapterId: string,
    fromSceneIndex: number,
    toChapterId: string,
    toSceneIndex: number
  ) => boolean;
}

export function createWorldBoardActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): WorldBoardActions {
  const commit = (book: Book | null): boolean => {
    const current = get().currentBook;
    if (!current || !book) return false;
    // Ошибка записи: не оставляем интерфейс с оптимистичным состоянием.
    return commitBook(set, get, book, {
      rollbackOnError: true,
      skipBookList: true,
    }).success;
  };

  return {
    setSceneLink: (chapterId, sceneIndex, link) => {
      const current = get().currentBook;
      if (!current) return false;
      return commit(setSceneLinkInBook(current, chapterId, sceneIndex, link));
    },
    reorderScenes: (chapterId, fromIndex, toIndex) => {
      const current = get().currentBook;
      if (!current) return false;
      return commit(reorderScenesInBook(current, chapterId, fromIndex, toIndex));
    },
    moveScene: (fromChapterId, fromSceneIndex, toChapterId, toSceneIndex) => {
      const current = get().currentBook;
      if (!current) {
        showError('Не удалось переместить сцену: книга не открыта');
        return false;
      }
      const ok = commit(
        moveSceneInBook(current, fromChapterId, fromSceneIndex, toChapterId, toSceneIndex)
      );
      if (ok) {
        showSuccess(
          fromChapterId === toChapterId
            ? 'Сцена переставлена'
            : 'Сцена перенесена в другую главу'
        );
      } else {
        showError('Не удалось переместить сцену: проверьте адрес и попробуйте ещё раз');
      }
      return ok;
    },
  };
}
