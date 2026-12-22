/**
 * Срез стора «сцены, POV и ветки»: хронология, точка зрения книги/главы/сцены,
 * разделение и слияние сцен, предшественники и удаление ветки. Вынесено из
 * `useBookStore` по тому же шву, что цели и сущности: фабрика получает
 * `set`/`get` стора, запись идёт через `commitBook` (кроме операций со сменой
 * активной главы/списка книг).
 */
import type { StoreApi } from 'zustand';
import type { BookState } from './useBookStore';
import { commitBook } from './commitBook';
import { invalidateContextCache } from '../utils/contextBuilder';
import {
  mergeSceneWithNextInBook,
  setScenePovInBook,
  splitChapterAtSelectionInBook,
  startSceneBeforeSelectionInBook,
} from '../utils/chapterStructure';
import {
  addSceneVariantInBook,
  deleteSceneVariantInBook,
  sceneTextAt,
  sceneVariantContent,
  updateSceneVariantInBook,
} from '../utils/sceneVariants';
import {
  removeBranchFromBook,
  setChapterPov as setChapterPovInBook,
  setChapterPredecessors as setChapterPredecessorsInBook,
} from '../utils/narrativeGraph';

type SceneActionKey =
  | 'setBookTimeline'
  | 'setBookPov'
  | 'startSceneBeforeSelection'
  | 'mergeSceneWithNext'
  | 'setScenePov'
  | 'splitChapterAtSelection'
  | 'setChapterPov'
  | 'setChapterPredecessors'
  | 'removeBranch'
  | 'addSceneVariant'
  | 'updateSceneVariant'
  | 'deleteSceneVariant'
  | 'applySceneVariant';

type SceneActions = Pick<BookState, SceneActionKey>;

export function createSceneActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): SceneActions {
  return {
  setBookTimeline: events => {
    const current = get().currentBook;
    if (!current) return;
    const updated = {
      ...current,
      timeline: events,
      updatedAt: Date.now(),
    };
    commitBook(set, get, updated);
  },

  setBookPov: pov => {
    const current = get().currentBook;
    if (!current) return;
    const trimmed = (pov ?? '').trim();
    const canon = { ...(current.canon ?? {}) };
    if (trimmed) canon.pov = trimmed;
    else delete canon.pov;
    const updated = {
      ...current,
      canon: Object.keys(canon).length > 0 ? canon : undefined,
      updatedAt: Date.now(),
    };
    invalidateContextCache(current.id);
    commitBook(set, get, updated);
  },

  startSceneBeforeSelection: (chapterId, selection) => {
    const current = get().currentBook;
    if (!current) return false;
    const updated = startSceneBeforeSelectionInBook(current, chapterId, selection);
    if (!updated) return false;
    invalidateContextCache(current.id);
    commitBook(set, get, updated);
    return true;
  },

  mergeSceneWithNext: (chapterId, sceneIndex) => {
    const current = get().currentBook;
    if (!current) return false;
    const updated = mergeSceneWithNextInBook(current, chapterId, sceneIndex);
    if (!updated) return false;
    invalidateContextCache(current.id);
    commitBook(set, get, updated);
    return true;
  },

  setScenePov: (chapterId, sceneIndex, pov) => {
    const current = get().currentBook;
    if (!current) return false;
    const updated = setScenePovInBook(current, chapterId, sceneIndex, pov);
    if (!updated) return false;
    invalidateContextCache(current.id);
    commitBook(set, get, updated);
    return true;
  },

  splitChapterAtSelection: (chapterId, selection) => {
    const current = get().currentBook;
    if (!current) return null;
    const result = splitChapterAtSelectionInBook(current, chapterId, selection);
    if (!result) return null;
    invalidateContextCache(current.id);
    commitBook(set, get, result.book);
    return result.newChapterId;
  },

  setChapterPov: (chapterId, pov) => {
    const current = get().currentBook;
    if (!current) return;
    const updated = setChapterPovInBook(current, chapterId, pov);
    if (updated === current) return;
    invalidateContextCache(current.id);
    commitBook(set, get, updated);
  },

  setChapterPredecessors: (chapterId, ids) => {
    const current = get().currentBook;
    if (!current) return;
    const updated = setChapterPredecessorsInBook(current, chapterId, ids);
    if (updated === current) return;
    invalidateContextCache(current.id);
    commitBook(set, get, updated);
  },

  removeBranch: branchId => {
    const current = get().currentBook;
    if (!current) return;
    const updated = removeBranchFromBook(current, branchId);
    // `null` — ветка была последней главой книги: удалять нечего.
    if (!updated) return;
    invalidateContextCache(current.id);
    const activeId = get().activeChapterId;
    commitBook(set, get, updated, {
      extra: {
        // Активная глава могла уехать вместе с веткой — открываем первую.
        activeChapterId: updated.chapters.some(ch => ch.id === activeId)
          ? activeId
          : updated.chapters[0]?.id ?? null,
      },
    });
  },

  addSceneVariant: (chapterId, sceneIndex, title) => {
    const current = get().currentBook;
    if (!current) return { ok: false, error: 'Книга не открыта' };
    const result = addSceneVariantInBook(current, chapterId, sceneIndex, title);
    if (!result.ok) return { ok: false, error: result.error };
    const saved = commitBook(set, get, result.book, { skipBookList: true });
    if (!saved.success) {
      return { ok: false, error: saved.error || 'Не удалось сохранить вариант' };
    }
    return { ok: true, variantId: result.variantId };
  },

  updateSceneVariant: (chapterId, sceneIndex, variantId, patch) => {
    const current = get().currentBook;
    if (!current) return { ok: false, error: 'Книга не открыта' };
    const result = updateSceneVariantInBook(current, chapterId, sceneIndex, variantId, patch);
    if (!result.ok) return { ok: false, error: result.error };
    const saved = commitBook(set, get, result.book, { skipBookList: true });
    if (!saved.success) {
      return { ok: false, error: saved.error || 'Не удалось сохранить вариант' };
    }
    return { ok: true, variantId: result.variantId };
  },

  deleteSceneVariant: (chapterId, sceneIndex, variantId) => {
    const current = get().currentBook;
    if (!current) return { ok: false, error: 'Книга не открыта' };
    const result = deleteSceneVariantInBook(current, chapterId, sceneIndex, variantId);
    if (!result.ok) return { ok: false, error: result.error };
    const saved = commitBook(set, get, result.book, { skipBookList: true });
    if (!saved.success) {
      return { ok: false, error: saved.error || 'Не удалось удалить вариант' };
    }
    return { ok: true };
  },

  applySceneVariant: (chapterId, sceneIndex, variantId) => {
    const current = get().currentBook;
    if (!current) return { ok: false, error: 'Книга не открыта' };
    const target = sceneVariantContent(current, chapterId, sceneIndex, variantId);
    if (!target.ok) return { ok: false, error: target.error };
    const chapter = current.chapters.find(item => item.id === chapterId);
    const before = chapter ? sceneTextAt(chapter, sceneIndex) : null;
    const variant = chapter?.sceneVariants?.[sceneIndex]?.find(item => item.id === variantId);
    if (variant && before === variant.text) {
      return { ok: true };
    }
    get().updateChapterContent(
      chapterId,
      target.content,
      true,
      `Применён вариант сцены ${sceneIndex + 1}: «${target.title}»`,
      undefined,
      undefined,
      undefined,
      'manual'
    );
    return { ok: true };
  },
  };
}
