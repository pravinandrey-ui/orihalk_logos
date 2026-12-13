import React, { useEffect, useMemo, useState } from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { SEARCH } from '../icons/semantics';
import { useBookStore } from '../../stores/useBookStore';
import { emitAppCommand } from '../../utils/commandBus';
import { searchBook } from '../../utils/bookSearch';
import { planBookReplace } from '../../utils/bookReplace';
import { askConfirm } from '../../utils/confirmAction';
import { flushPendingContent } from '../../utils/pendingEdits';
import { showActionToast } from '../../utils/toast';
import type { Book } from '../../types/book';
import { formatGrouped } from '../../utils/volumeCounters';

interface BookSearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  book: Book;
}

/**
 * Поиск по всей книге: главы, контекст, переход к цитате.
 *
 * Замены здесь нет: это отдельный опасный шаг. Клик по совпадению открывает
 * главу и подсвечивает цитату тем же `focus-style-quote`, что карточки стиля и
 * комментарии.
 */
export const BookSearchDialog: React.FC<BookSearchDialogProps> = ({
  open,
  onOpenChange,
  book,
}) => {
  const setActiveChapter = useBookStore(state => state.setActiveChapter);
  const replaceChapterContents = useBookStore(state => state.replaceChapterContents);
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setReplacement('');
    setCaseSensitive(false);
  }, [open]);

  const result = useMemo(
    () => searchBook(book, query, { caseSensitive, limit: 200 }),
    [book, query, caseSensitive]
  );
  const replacePlan = useMemo(
    () => planBookReplace(book, query, replacement, { caseSensitive }),
    [book, query, replacement, caseSensitive]
  );

  const applyReplace = async () => {
    // Сначала записываем отложенные правки редактора: иначе план построен по
    // старому тексту, а подтверждение открывает окно, в котором debounce
    // успевает сохранить новый — и замена затрёт его.
    flushPendingContent();
    const live = useBookStore.getState().currentBook ?? book;
    const livePlan = planBookReplace(live, query, replacement, { caseSensitive });
    if (livePlan.total === 0) return;
    const confirmed = await askConfirm({
      title: 'Заменить по всей книге?',
      description: `Будет заменено ${livePlan.total} совпадений в ${livePlan.chapters.length} главах. Каждая глава получит срез истории.`,
      confirmLabel: 'Заменить',
    });
    if (!confirmed) return;
    // Пока диалог подтверждения был открыт, редактор мог сохранить новую
    // правку или агент — дописать главу. Считаем план ещё раз по живому тексту.
    flushPendingContent();
    const finalBook = useBookStore.getState().currentBook ?? live;
    const finalPlan = planBookReplace(finalBook, query, replacement, { caseSensitive });
    if (finalPlan.total === 0) return;
    replaceChapterContents(
      finalPlan.chapters.map(chapter => ({
        chapterId: chapter.chapterId,
        content: chapter.content,
        snapshotDesc: `Замена «${finalPlan.query}» → «${finalPlan.replacement}»`,
      }))
    );
    // Один шаг назад без журнала: вернуть исходники, не плодя второй срез.
    // Но только те главы, которые не изменились после замены: иначе «Отменить»
    // затрёт свежую правку автора или второй прогон замены.
    const originals = finalPlan.chapters.map(chapter => ({
      chapterId: chapter.chapterId,
      content: chapter.original,
      replaced: chapter.content,
      saveSnapshot: false,
    }));
    showActionToast(`Заменено совпадений: ${finalPlan.total}`, {
      actionLabel: 'Отменить',
      description: 'Вернуть текст глав до замены.',
      onAction: () => {
        const liveNow = useBookStore.getState().currentBook;
        if (!liveNow) return;
        const safe = originals.filter(item => {
          const current = liveNow.chapters.find(chapter => chapter.id === item.chapterId);
          return current?.content === item.replaced;
        });
        if (safe.length > 0) replaceChapterContents(safe);
      },
    });
    onOpenChange(false);
  };

  const jump = (chapterId: string, start: number, end: number) => {
    const chapter = book.chapters.find(item => item.id === chapterId);
    const content = chapter?.content ?? '';
    // Берём совпавший фрагмент с контекстом: так регистр совпадает с текстом,
    // а повторное слово не уводит подсветку к первому вхождению.
    const from = Math.max(0, start - 20);
    const to = Math.min(content.length, end + 20);
    const quote = content.slice(from, to).trim() || content.slice(start, end);
    setActiveChapter(chapterId);
    onOpenChange(false);
    // Редактор другой главы монтируется этим же кадром; команда — после него.
    setTimeout(() => emitAppCommand({ type: 'focus-style-quote', quote }), 80);
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      icon={<SEARCH className="h-5 w-5" />}
      title="Найти в книге"
      description="Поиск по тексту всех глав · переход к цитате"
      testId="book-search-dialog"
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={query}
            onChange={event => setQuery(event.target.value)}
            autoFocus
            placeholder="Слово или фраза"
            aria-label="Поиск по книге"
            className="min-w-0 flex-1 rounded-xl border border-zinc-200 bg-white px-2.5 py-2 text-sm text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-primary/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <Button
            variant={caseSensitive ? 'default' : 'outline'}
            size="sm"
            onClick={() => setCaseSensitive(value => !value)}
            className="h-8 rounded-xl text-2xs"
          >
            Учитывать регистр
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            value={replacement}
            onChange={event => setReplacement(event.target.value)}
            placeholder="Заменить на…"
            aria-label="Текст замены"
            data-testid="book-replace-input"
            className="min-w-0 flex-1 rounded-xl border border-zinc-200 bg-white px-2.5 py-2 text-sm text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-primary/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => void applyReplace()}
            disabled={replacePlan.total === 0}
            data-testid="book-replace-apply"
            className="h-8 rounded-xl text-2xs"
          >
            Заменить всё{replacePlan.total > 0 ? ` (${replacePlan.total})` : ''}
          </Button>
        </div>

        {query.trim().length >= 2 && (
          <p className="text-2xs text-muted-foreground">
            {result.matches.length > 0
              ? `${formatGrouped(result.matches.length)} совпадений в ${formatGrouped(result.chapters)} главах${result.truncated ? ' · показаны первые 200' : ''}`
              : 'Ничего не найдено.'}
          </p>
        )}

        {result.matches.length > 0 && (
          <ul className="max-h-[55vh] space-y-1.5 overflow-auto pr-1" data-testid="book-search-results">
            {result.matches.map(match => (
              <li key={`${match.chapterId}-${match.start}`}>
                <button
                  type="button"
                  onClick={() => jump(match.chapterId, match.start, match.end)}
                  className="w-full rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-2.5 text-left text-xs leading-relaxed transition-colors hover:border-primary/40 dark:border-zinc-800 dark:bg-zinc-900/40"
                >
                  <span className="mb-0.5 block text-2xs font-semibold text-primary">
                    Глава {match.chapterNumber} · {match.chapterTitle}
                  </span>
                  <span className="text-zinc-600 dark:text-zinc-300">
                    …{match.before}
                    <mark className="rounded bg-primary/15 px-0.5 text-zinc-900 dark:text-zinc-50">
                      {book.chapters
                        .find(chapter => chapter.id === match.chapterId)
                        ?.content?.slice(match.start, match.end) ?? query}
                    </mark>
                    {match.after}…
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ModalShell>
  );
};
