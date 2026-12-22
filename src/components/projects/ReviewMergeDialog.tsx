import React, { useEffect, useMemo, useState } from 'react';
import type { Book } from '../../types/book';
import type { ReviewComment } from '../../types/reviewComment';
import type { ReviewCopyPackage } from '../../utils/reviewCopy';
import {
  applyReviewHunks,
  incomingReviewComments,
  reviewDiffHunks,
} from '../../utils/reviewCopy';
import { anchorReviewComment } from '../../utils/reviewComments';
import { useBookStore } from '../../stores/useBookStore';
import { useVolumePrefsStore } from '../../stores/useVolumePrefsStore';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { showError, showSuccess } from '../../utils/toast';
import { formatCounterValue } from '../../utils/volumeCounters';
import { CONFIRM } from '../icons/semantics';

interface ChapterComparison {
  chapterId: string;
  title: string;
  hunks: ReturnType<typeof reviewDiffHunks>;
  changedHunks: number;
  incomingComments: ReviewComment[];
  incomingContent: string;
  incomingChapterId: string;
}

/** Сравнение и слияние вернувшейся рецензионной копии с текущей книгой автора. */
export const ReviewMergeDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  baseBook: Book | null;
  pkg: ReviewCopyPackage | null;
  /** Вызывается после применения выбранных правок (для синхронизации/очереди). */
  onApplied?: () => void;
}> = ({ open, onOpenChange, baseBook, pkg, onApplied }) => {
  const primaryFormat = useVolumePrefsStore(state => state.formats[0] ?? 'authorSheets');
  const [accepted, setAccepted] = useState<Record<string, Set<number>>>({});
  const [acceptedComments, setAcceptedComments] = useState<Record<string, Set<string>>>({});
  const [applyBible, setApplyBible] = useState(false);
  const [openChapters, setOpenChapters] = useState<Set<string>>(new Set());

  const comparisons = useMemo<ChapterComparison[]>(() => {
    if (!baseBook || !pkg) return [];
    const items: ChapterComparison[] = [];
    for (const current of baseBook.chapters) {
      const incoming = pkg.book.chapters.find(chapter => chapter.id === current.id);
      if (!incoming) continue;
      const hunks = reviewDiffHunks(current.content || '', incoming.content || '');
      const changedHunks = hunks.filter(hunk => hunk.changed && hunk.before !== hunk.after).length;
      const incomingComments = incomingReviewComments(current, incoming);
      if (changedHunks === 0 && incomingComments.length === 0) continue;
      items.push({
        chapterId: current.id,
        title: `Глава ${current.number}. ${current.title}`,
        hunks,
        changedHunks,
        incomingComments,
        incomingContent: incoming.content || '',
        incomingChapterId: incoming.id,
      });
    }
    return items;
  }, [baseBook, pkg]);

  const bibleDiffers = useMemo(() => {
    if (!baseBook || !pkg?.includeBible) return false;
    return (
      JSON.stringify(baseBook.entities) !== JSON.stringify(pkg.book.entities) ||
      JSON.stringify(baseBook.timeline ?? []) !== JSON.stringify(pkg.book.timeline ?? []) ||
      JSON.stringify(baseBook.terms ?? []) !== JSON.stringify(pkg.book.terms ?? [])
    );
  }, [baseBook, pkg]);

  useEffect(() => {
    if (!open) return;
    setAccepted({});
    setAcceptedComments({});
    setApplyBible(false);
    setOpenChapters(new Set(comparisons.length > 0 ? [comparisons[0].chapterId] : []));
  }, [open, comparisons]);

  if (!baseBook || !pkg) return null;

  const toggleHunk = (chapterId: string, hunkId: number) => {
    setAccepted(prev => {
      const next = { ...prev };
      const set = new Set(next[chapterId] ?? []);
      if (set.has(hunkId)) set.delete(hunkId);
      else set.add(hunkId);
      next[chapterId] = set;
      return next;
    });
  };

  const acceptAll = (item: ChapterComparison) => {
    setAccepted(prev => ({
      ...prev,
      [item.chapterId]: new Set(
        item.hunks.filter(hunk => hunk.changed && hunk.before !== hunk.after).map(hunk => hunk.id)
      ),
    }));
  };

  const toggleComment = (chapterId: string, commentId: string) => {
    setAcceptedComments(prev => {
      const next = { ...prev };
      const set = new Set(next[chapterId] ?? []);
      if (set.has(commentId)) set.delete(commentId);
      else set.add(commentId);
      next[chapterId] = set;
      return next;
    });
  };

  const clearChapter = (chapterId: string) => {
    setAccepted(prev => ({ ...prev, [chapterId]: new Set() }));
    setAcceptedComments(prev => ({ ...prev, [chapterId]: new Set() }));
  };

  const applyChanges = () => {
    const store = useBookStore.getState();
    const fresh = store.currentBook;
    if (fresh) {
      const stale = comparisons.some(item => {
        const before = baseBook.chapters.find(chapter => chapter.id === item.chapterId);
        const now = fresh.chapters.find(chapter => chapter.id === item.chapterId);
        return !before || !now || (now.content || '') !== (before.content || '');
      });
      if (stale) {
        showError(
          'Текст книги изменился после открытия сравнения. Закройте и откройте рецензионную копию заново.'
        );
        return;
      }
    }
    let appliedChapters = 0;
    let addedComments = 0;
    for (const item of comparisons) {
      const current = baseBook.chapters.find(chapter => chapter.id === item.chapterId);
      const incoming = pkg.book.chapters.find(chapter => chapter.id === item.incomingChapterId);
      if (!current || !incoming) continue;
      const result = applyReviewHunks(item.hunks, accepted[item.chapterId] ?? new Set());
      if (result !== (current.content || '')) {
        store.updateChapterContent(
          item.chapterId,
          result,
          true,
          'Правки рецензента',
          undefined,
          undefined,
          undefined,
          'manual'
        );
        appliedChapters += 1;
      }
      const selectedComments = acceptedComments[item.chapterId] ?? new Set<string>();
      for (const comment of item.incomingComments) {
        if (!selectedComments.has(comment.id)) continue;
        const anchored = anchorReviewComment(result, {
          quote: comment.quote,
          text: comment.text,
          severity: comment.severity,
          source: comment.source,
          suggestion: comment.suggestion,
        });
        store.addReviewComment(item.chapterId, anchored);
        addedComments += 1;
      }
    }
    if (applyBible && pkg.includeBible) {
      store.applyReviewEntities(pkg.book.entities);
      store.setBookTimeline(pkg.book.timeline ?? []);
      store.setBookTerms(pkg.book.terms ?? []);
    }
    const parts = [
      appliedChapters > 0 ? `глав изменено: ${appliedChapters}` : '',
      addedComments > 0 ? `комментариев добавлено: ${addedComments}` : '',
      applyBible ? 'Библия обновлена' : '',
    ].filter(Boolean);
    showSuccess(parts.length > 0 ? `Правки применены: ${parts.join(', ')}` : 'Изменений не выбрано');
    onApplied?.();
    onOpenChange(false);
  };

  const bytesText = (text: string) =>
    formatCounterValue(
      { words: Math.round(text.length / 6.2), chars: text.length },
      primaryFormat
    );
  const canApply =
    comparisons.some(item => (accepted[item.chapterId]?.size ?? 0) > 0) ||
    comparisons.some(item => (acceptedComments[item.chapterId]?.size ?? 0) > 0) ||
    (applyBible && bibleDiffers);

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="4xl"
      title="Вернулась рецензионная копия"
      description={`База: «${pkg.baseTitle}». Отметьте изменения, которые принять; каждое изменение можно принять или отклонить отдельно.`}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Закрыть
          </Button>
          <Button
            onClick={applyChanges}
            disabled={!canApply}
            className="gap-1.5"
            data-testid="review-merge-apply"
          >
            <CONFIRM className="h-4 w-4" /> Применить выбранное
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {comparisons.length === 0 && !bibleDiffers && (
          <p className="rounded-xl bg-zinc-50 p-4 text-xs text-muted-foreground dark:bg-zinc-800/40">
            В рецензионной копии нет новых правок текста, комментариев или Библии относительно
            текущей версии.
          </p>
        )}

        {comparisons.map(item => {
          const opened = openChapters.has(item.chapterId);
          const acceptedSet = accepted[item.chapterId] ?? new Set<number>();
          return (
            <div
              key={item.chapterId}
              className="rounded-2xl border border-zinc-200/80 bg-card p-3 dark:border-zinc-800"
              data-testid={`review-merge-chapter-${item.chapterId}`}
            >
              <button
                type="button"
                onClick={() =>
                  setOpenChapters(prev => {
                    const next = new Set(prev);
                    if (next.has(item.chapterId)) next.delete(item.chapterId);
                    else next.add(item.chapterId);
                    return next;
                  })
                }
                className="flex w-full items-center justify-between gap-2 text-left"
              >
                <span className="text-xs font-bold text-foreground">{item.title}</span>
                <span className="text-2xs text-muted-foreground">
                  изменений: {item.changedHunks}
                  {item.incomingComments.length > 0 ? ` · комментариев: ${item.incomingComments.length}` : ''} ·{' '}
                  {opened ? 'свернуть' : 'показать'}
                </span>
              </button>

              {opened && (
                <div className="mt-3 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => acceptAll(item)}
                      className="h-7 rounded-lg px-2 text-2xs"
                    >
                      Принять все правки главы
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => clearChapter(item.chapterId)}
                      className="h-7 rounded-lg px-2 text-2xs"
                    >
                      Оставить мою версию
                    </Button>
                  </div>

                  {item.hunks.map(hunk => {
                    if (!hunk.changed || hunk.before === hunk.after) return null;
                    const checked = acceptedSet.has(hunk.id);
                    return (
                      <label
                        key={hunk.id}
                        className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-200/80 p-2.5 dark:border-zinc-800"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => toggleHunk(item.chapterId, hunk.id)}
                          className="mt-0.5"
                        />
                        <span className="min-w-0 flex-1 space-y-1 text-xs">
                          <span className="block rounded-lg bg-danger/10 px-2 py-1 text-foreground line-through decoration-danger/40">
                            {hunk.before || '—'}
                          </span>
                          <span className="block rounded-lg bg-success/10 px-2 py-1 text-foreground">
                            {hunk.after || '—'}
                          </span>
                          <span className="block text-2xs text-muted-foreground">
                            {checked ? 'Будет принята версия рецензента' : 'Останется ваш текст'}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                  {item.changedHunks === 0 && (
                    <p className="text-2xs text-muted-foreground">
                      Текст не изменён; отметьте новые комментарии, которые нужно добавить.
                    </p>
                  )}
                  {item.incomingComments.length > 0 && (
                    <div className="space-y-1.5 rounded-xl border border-border bg-muted/30 p-2.5">
                      <div className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Новые комментарии рецензента
                      </div>
                      {item.incomingComments.map(comment => {
                        const checked =
                          acceptedComments[item.chapterId]?.has(comment.id) ?? false;
                        return (
                          <label
                            key={comment.id}
                            className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-background/60 p-2 text-xs"
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() =>
                                toggleComment(item.chapterId, comment.id)
                              }
                              className="mt-0.5"
                            />
                            <span className="min-w-0 flex-1 space-y-0.5">
                              {comment.quote && (
                                <span className="block text-2xs italic text-muted-foreground">
                                  «{comment.quote}»
                                </span>
                              )}
                              <span className="block text-foreground">{comment.text}</span>
                              {comment.suggestion && (
                                <span className="block text-2xs text-muted-foreground">
                                  Совет: {comment.suggestion}
                                </span>
                              )}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {bibleDiffers && (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-zinc-200/80 bg-card p-3 text-xs dark:border-zinc-800">
            <Checkbox
              checked={applyBible}
              onCheckedChange={value => setApplyBible(value === true)}
              className="mt-0.5"
            />
            <span>
              <span className="block font-semibold text-foreground">
                Применить Библию и хронологию рецензента
              </span>
              <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">
                Персонажи, локации, предметы, линии, термины и события будут заменены версией из
                присланной копии. Текст книги обновится только по отмеченным фрагментам.
              </span>
              <span className="mt-1 block text-2xs text-muted-foreground">
                Текущий объём книги: {bytesText(baseBook.chapters.map(ch => ch.content || '').join(''))}
              </span>
            </span>
          </label>
        )}
      </div>
    </ModalShell>
  );
};
