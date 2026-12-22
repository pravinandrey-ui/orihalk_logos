/**
 * Срез стора «жизненный цикл главы и телеметрия этапов»: откат версии,
 * удаление, переименование и перестановка глав, запись провенанса прогона и
 * обновление стилевых замечаний. Вынесено из `useBookStore`; изменение
 * активной главы и списка книг остаётся в том же `set`/`get`-контракте.
 */
import type { StoreApi } from 'zustand';
import type { Book } from '../types/book';
import type { ChapterRunInfo } from '../types/analysis';
import type { BookState } from './useBookStore';
import { invalidateContextCache } from '../utils/contextBuilder';
import { commitBook } from './commitBook';
import { buildStyleFingerprint } from '../utils/styleFingerprint';
import { resolveChapterWordRange } from '../utils/chapterVolume';
import { resolveBookPipeline } from '../utils/pipelineResolve';
import { materializeSnapshot } from '../utils/chapterHistory';
import { normalizeChapterTitle } from '../utils/chapterTitle';
import { deleteChapterKeepingStories, reorderChaptersKeepingStories } from './bookStoryActions';
import { applyStyleFeedbackUpdate } from './chapterStyleFeedback';

type ChapterLifecycleActionKey =
  | 'revertChapterVersion'
  | 'deleteChapter'
  | 'updateChapterTitle'
  | 'reorderChapters'
  | 'recordStageRun'
  | 'updateChapterStyleFeedback';

type ChapterLifecycleActions = Pick<BookState, ChapterLifecycleActionKey>;

export function createChapterLifecycleActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): ChapterLifecycleActions {
  return {
  revertChapterVersion: (chapterId, snapshotId) => {
    const current = get().currentBook;
    if (!current) return;

    const targetChapter = current.chapters.find(ch => ch.id === chapterId);
    if (!targetChapter) return;

    const snapshot = targetChapter.contentHistory.find(s => s.id === snapshotId);
    if (!snapshot) return;

    // Срез может быть патчем — текст собираем по цепочке. Обрыв цепочки
    // означает «версия недоступна»: откатывать нечего, молча пишем мусор нельзя.
    const text = materializeSnapshot(targetChapter.contentHistory, snapshotId);
    if (text === null) return;

    // Текущий текст становится срезом, затем пишем текст выбранной версии.
    get().updateChapterContent(
      chapterId,
      text,
      true,
      `Откат к версии от ${new Date(snapshot.timestamp).toLocaleTimeString()}`,
      undefined,
      undefined,
      undefined,
      'revert'
    );
  },

  deleteChapter: chapterId => {
    const current = get().currentBook;
    // У сборника удаление проходит через структуру рассказов: последняя глава
    // рассказа уносит рассказ целиком, а последний рассказ удалить нельзя.
    const updated = current?.stories?.length
      ? deleteChapterKeepingStories(current, chapterId)
      : current && current.chapters.length > 1
        ? {
            ...current,
            chapters: current.chapters
              .filter(ch => ch.id !== chapterId)
              .map((ch, idx) => ({ ...ch, number: idx + 1 })),
            updatedAt: Date.now(),
          }
        : null;
    if (!current || !updated) return;

    const nextActiveId =
      get().activeChapterId === chapterId
        ? updated.chapters[0]?.id || null
        : get().activeChapterId;

    invalidateContextCache(current.id);
    commitBook(set, get, updated, { extra: { activeChapterId: nextActiveId } });
  },

  updateChapterTitle: (chapterId, title, options) => {
    const current = get().currentBook;
    if (!current) return;

    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      // Авторское название — контракт: Plan/World могут предложить своё, но не
      // перезаписать уже выбранное. Правка автором снова разрешает и фиксирует.
      if (options?.source === 'ai' && ch.titleLocked) return ch;
      return {
        ...ch,
        title: normalizeChapterTitle(title, ch.title),
        ...(options?.source === 'author' ? { titleLocked: true } : {}),
      };
    });

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    commitBook(set, get, updated, { skipBookList: true });
  },

  reorderChapters: (fromIndex, toIndex) => {
    const current = get().currentBook;
    if (!current) return;

    // Сборник: перенос главы меняет рассказ по соседям, иначе границы рассказа
    // разорвались бы (группировка идёт по смежным главам).
    if (current.stories?.length) {
      const reordered = reorderChaptersKeepingStories(current, fromIndex, toIndex);
      if (reordered === current) return;
      const activeId = get().activeChapterId;
      invalidateContextCache(current.id);
      commitBook(set, get, reordered, {
        extra: {
          activeChapterId: reordered.chapters.some(ch => ch.id === activeId)
            ? activeId
            : reordered.chapters[0]?.id || null,
        },
      });
      return;
    }

    const chapters = [...current.chapters];
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= chapters.length ||
      toIndex >= chapters.length ||
      fromIndex === toIndex
    ) {
      return;
    }

    const [moved] = chapters.splice(fromIndex, 1);
    chapters.splice(toIndex, 0, moved);
    const renumbered = chapters.map((ch, idx) => ({ ...ch, number: idx + 1 }));

    const updated: Book = { ...current, chapters: renumbered, updatedAt: Date.now() };
    commitBook(set, get, updated, { skipBookList: true });
  },

  recordStageRun: (chapterId, entry, options) => {
    const current = get().currentBook;
    if (!current) return;
    const chapter = current.chapters.find(ch => ch.id === chapterId);
    if (!chapter) return;

    // Версия, из которой стартовал прогон: у отложенного применения (предложение
    // редактуры) это версия на старте, а не текущая на момент записи.
    const textVersion = options?.textUpdatedAt ?? chapter.contentUpdatedAt;
    const prev = chapter.pendingRun;
    const sameTextVersion = prev?.textUpdatedAt === textVersion;
    // Первый этап фиксирует условия прогона; дальше они не перезаписываются.
    const base: ChapterRunInfo =
      sameTextVersion && prev
        ? prev
        : {
            textUpdatedAt: textVersion,
            stages: [],
            styleFingerprint: buildStyleFingerprint(current),
            wordRange: resolveChapterWordRange(current),
            pipelineId: resolveBookPipeline(current).id,
          };

    const pendingRun: ChapterRunInfo = {
      ...base,
      stages: [...base.stages.filter(stage => stage.agentId !== entry.agentId), entry],
    };

    const chapters = current.chapters.map(ch =>
      ch.id === chapterId ? { ...ch, pendingRun } : ch
    );
    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    commitBook(set, get, updated, { skipBookList: true });
  },

  updateChapterStyleFeedback: (chapterId, updater) => {
    const current = get().currentBook;
    if (!current) return;
    const chapters = current.chapters.map(ch =>
      ch.id === chapterId ? applyStyleFeedbackUpdate(ch, updater) : ch
    );
    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    commitBook(set, get, updated, { skipBookList: true });
  },
  };
}
