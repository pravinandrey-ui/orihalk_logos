/**
 * Срез стора «запись текста и паспорта глав»: обновление прозы, сводки и идей
 * главы, пакетная замена текстов. Вынесено из `useBookStore`; нормализация и
 * срез истории остаются в `chapterContentUpdate`, а стор пишет единым путём
 * `commitBook` (или сохраняет без смены списка книг, как раньше).
 */
import type { StoreApi } from 'zustand';
import type { Book, Chapter } from '../types/book';
import type { BookState } from './useBookStore';
import { commitBook } from './commitBook';
import { applyContentUpdate } from './chapterContentUpdate';
import { invalidateContextCache } from '../utils/contextBuilder';
import { normalizeMetaText } from '../utils/proseCleaner';
import { normalizeIdeas, reconcileIdeasInWork } from '../utils/chapterIdeas';
import { rebaseReviewComments } from '../utils/reviewComments';
import { normalizeChapterTitle } from '../utils/chapterTitle';
import { isDefaultChapterTitle, pickChapterTitle } from '../utils/chapterAutoTitle';

/**
 * Согласовать «идеи в работу» с новым паспортом главы.
 *
 * `undefined` — подсказки не приходили, старый выбор не трогаем (сценарий
 * «идеи взяты в работу»). Если набор тот же — тоже не трогаем: перегенерация
 * паспорта с теми же идеями не должна сбрасывать выбор автора. Меняется набор —
 * из `ideasInWork` уходят идеи, которых больше нет среди подсказок модели и идей
 * автора; пустой остаток снимает поле целиком.
 */
function withReconciledIdeas(
  ch: Chapter,
  nextSuggestions: string[] | undefined,
  previousSuggestions: string[] | undefined
): Chapter {
  if (nextSuggestions === undefined) return ch;
  const before = normalizeIdeas(previousSuggestions);
  const unchanged =
    before.length === nextSuggestions.length &&
    before.every((idea, index) => idea === nextSuggestions[index]);
  if (unchanged) return ch;

  const kept = reconcileIdeasInWork(ch, nextSuggestions);
  if (kept.length === 0) {
    if (!ch.ideasInWork) return ch;
    const { ideasInWork: _cleared, ...rest } = ch;
    return rest;
  }
  if (normalizeIdeas(ch.ideasInWork).join('\u0001') === kept.join('\u0001')) return ch;
  return { ...ch, ideasInWork: kept };
}

type ChapterContentActionKey =
  | 'updateChapterContent'
  | 'updateChapterSummaryAndSuggestions'
  | 'replaceChapterContents';

type ChapterContentActions = Pick<BookState, ChapterContentActionKey>;

export function createChapterContentActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): ChapterContentActions {
  return {
  updateChapterContent: (
    chapterId,
    content,
    saveSnapshot = false,
    snapshotDesc,
    summary,
    continuationSuggestions,
    suggestedTitle,
    snapshotSource
  ) => {
    const current = get().currentBook;
    if (!current) return;

    // BUG-1: чистим ведущие `:`/`-`/`•`/нумерацию на границе записи — иначе
    // символы просачиваются в UI из любого источника (в т.ч. внешнего чата).
    const cleanSummary = summary !== undefined ? normalizeMetaText(summary) : undefined;
    const cleanSuggestions =
      continuationSuggestions !== undefined ? normalizeIdeas(continuationSuggestions) : undefined;

    // Один timestamp на всю запись: по нему же сверяется провенанс прогона.
    const stamp = Date.now();
    // Правило записи (версия текста, провенанс, срез истории, автоназвание) —
    // `stores/chapterContentUpdate.ts`: стор только нормализует и сохраняет.
    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      const update = withReconciledIdeas(
        applyContentUpdate(ch, {
          content,
          stamp,
          saveSnapshot,
          snapshotDesc,
          summary: cleanSummary,
          continuationSuggestions: cleanSuggestions,
          suggestedTitle,
          snapshotSource,
        }),
        cleanSuggestions,
        ch.continuationSuggestions
      );
      // Якоря комментариев пересчитываются на каждой записи текста: правка выше
      // не должна уводить замечание, а исчезнувшая цитата — терять его.
      if (update.reviewComments?.length) {
        update.reviewComments = rebaseReviewComments(update.content, update.reviewComments);
      }
      return update;
    });

    const updated: Book = { ...current, chapters, updatedAt: stamp };
    invalidateContextCache(current.id);
    commitBook(set, get, updated);
  },

  updateChapterSummaryAndSuggestions: (chapterId, summary, continuationSuggestions, suggestedTitle) => {
    const current = get().currentBook;
    if (!current) return;

    const cleanSummary = summary !== undefined ? normalizeMetaText(summary) : undefined;
    const cleanSuggestions =
      continuationSuggestions !== undefined ? normalizeIdeas(continuationSuggestions) : undefined;

    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      // Правило названия — то же, что при записи прозы: заглушку («Глава 4»)
      // заменяем осмысленным именем, авторское название не трогаем.
      const autoTitle = suggestedTitle
        ? pickChapterTitle({
            suggested: suggestedTitle,
            plan: ch.plan,
            prose: ch.content,
            number: ch.number,
          })
        : '';
      const title =
        autoTitle && !ch.titleLocked && isDefaultChapterTitle(ch.title, ch.number)
          ? autoTitle
          : normalizeChapterTitle(ch.title, ch.title);
      return withReconciledIdeas(
        {
          ...ch,
          title,
          summary: cleanSummary ?? ch.summary,
          ...(cleanSummary !== undefined ? { summaryStale: undefined } : {}),
          continuationSuggestions: cleanSuggestions ?? ch.continuationSuggestions,
        },
        cleanSuggestions,
        ch.continuationSuggestions
      );
    });

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    commitBook(set, get, updated, { skipBookList: true });
  },

  replaceChapterContents: entries => {
    const current = get().currentBook;
    if (!current || entries.length === 0) return;
    const byId = new Map(entries.map(entry => [entry.chapterId, entry] as const));
    const stamp = Date.now();
    let touched = false;
    const chapters = current.chapters.map(ch => {
      const entry = byId.get(ch.id);
      if (!entry) return ch;
      touched = true;
      const update = applyContentUpdate(ch, {
        content: entry.content,
        stamp,
        saveSnapshot: entry.saveSnapshot !== false,
        snapshotDesc: entry.snapshotDesc,
        snapshotSource: 'ai',
      });
      if (update.reviewComments?.length) {
        update.reviewComments = rebaseReviewComments(update.content, update.reviewComments);
      }
      return update;
    });
    if (!touched) return;
    const updated: Book = { ...current, chapters, updatedAt: stamp };
    invalidateContextCache(current.id);
    commitBook(set, get, updated);
  },
  };
}
