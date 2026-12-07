import React, { useEffect, useMemo, useState } from 'react';
import { Chapter, VersionSnapshot } from '../../types/book';
import { useBookStore } from '../../stores/useBookStore';
import { Button } from '../ui/button';
import { History, RotateCcw, FileText, Loader2 } from 'lucide-react';
import { countLabel, versionsLabel } from '../../utils/pluralize';
import { DiffStats, diffStats } from '../../utils/textDiff';
import { diffManyAsync } from '../../utils/textDiffWorker';
import { materializeSnapshot } from '../../utils/chapterHistory';
import { getErrorMessage } from '../../utils/errors';
import { reportError } from '../../utils/errorReporter';
import { showActionToast, showError, showSuccess } from '../../utils/toast';
import { actualizeBible } from '../../utils/bibleActualization';
import { launchWorldChannel } from '../../utils/launchChannel';
import { toast } from 'sonner';
import { ModalShell } from '../ui/modal-shell';
import { VersionRevertDialog } from './VersionRevertDialog';

/** Подписи источника среза в списке истории. */
const SNAPSHOT_SOURCE_LABELS: Record<'manual' | 'ai' | 'revert', string> = {
  manual: 'ручная',
  ai: 'ИИ',
  revert: 'откат',
};

export interface ChapterHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chapter: Chapter;
  /**
   * Текущий текст редактора. Diff считается от него, а не от сохранённой
   * главы: автор смотрит на то, что видит, даже если debounce ещё не прошёл.
   */
  content: string;
}

/**
 * Пустой журнал: одна модульная ссылка, а не новый `[]` на каждый рендер —
 * иначе `historyItems` пересобирался бы вместе с `useMemo`.
 */
const EMPTY_SNAPSHOTS: VersionSnapshot[] = [];

/** Скелетон строки истории на время загрузки журнала или расчёта diff. */
const HistorySkeleton: React.FC = () => (
  <div className="space-y-2" aria-hidden>
    {[0, 1, 2].map(row => (
      <div
        key={row}
        className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800"
      >
        <div className="w-full space-y-2">
          <span className="block h-2.5 w-1/2 animate-pulse rounded-full bg-zinc-200/80 dark:bg-zinc-800" />
          <span className="block h-2 w-1/3 animate-pulse rounded-full bg-zinc-200/60 dark:bg-zinc-800/70" />
        </div>
        <span className="h-7 w-20 shrink-0 animate-pulse rounded-lg bg-zinc-200/70 dark:bg-zinc-800" />
      </div>
    ))}
  </div>
);

/**
 * Журнал версий главы и откат — отдельный от редактора экран.
 *
 * Текст среза материализует `materializeSnapshot`: в журнале он может быть
 * патчем, поэтому `null` — честное «версия недоступна», а не мусор в диалоге.
 *
 * История живёт лениво (`loadChapterHistory`): в книге у главы только «хвост»
 * цепочки, полный журнал диалог догружает сам при открытии. Diff всех срезов
 * считается одним запросом в воркер; закрытие отменяет расчёт.
 */
export const ChapterHistoryDialog: React.FC<ChapterHistoryDialogProps> = ({
  open,
  onOpenChange,
  chapter,
  content,
}) => {
  const revertChapterVersion = useBookStore(state => state.revertChapterVersion);
  const currentBook = useBookStore(state => state.currentBook);
  const isHistoryLoading = useBookStore(state => state.historyLoading[chapter.id] ?? false);
  const loadChapterHistory = useBookStore(state => state.loadChapterHistory);

  /** Версия к откату вместе с её текстом: в журнале текст может быть патчем. */
  const [revertTarget, setRevertTarget] = useState<{
    snap: VersionSnapshot;
    text: string;
  } | null>(null);
  const [isReverting, setIsReverting] = useState(false);

  // Полный журнал грузится только при открытии — это единственное место,
  // которое тянет снимки из IndexedDB.
  useEffect(() => {
    if (!open) return;
    void loadChapterHistory(chapter.id);
  }, [open, chapter.id, loadChapterHistory]);

  // Журнал берётся из книги: `loadChapterHistory` дописывает цепочку в саму главу,
  // поэтому отдельной карты сессии нет — устареть ей негде.
  const history = chapter.contentHistory ?? EMPTY_SNAPSHOTS;
  const historyCount = Math.max(history.length, chapter.historyCount ?? 0);

  // Версии с материализованным текстом: в журнале текст хранится патчами,
  // поэтому «Версия недоступна» — честный ответ на обрыв цепочки, а не мусор.
  const historyItems = useMemo(() => {
    return history.map(snap => ({ snap, text: materializeSnapshot(history, snap.id) }));
  }, [history]);

  /** Отличия каждой версии от текущего текста — одним проходом в воркере. */
  const [diffs, setDiffs] = useState<Map<string, DiffStats>>(new Map());
  const [isDiffLoading, setIsDiffLoading] = useState(false);

  useEffect(() => {
    if (!open) {
      setDiffs(new Map());
      setIsDiffLoading(false);
      return;
    }
    if (historyItems.length === 0) {
      setDiffs(new Map());
      return;
    }
    const controller = new AbortController();
    setDiffs(new Map());
    setIsDiffLoading(true);
    diffManyAsync(
      historyItems.map(item => ({ id: item.snap.id, text: item.text })),
      content,
      { signal: controller.signal }
    )
      .then(tokensById => {
        const next = new Map<string, DiffStats>();
        tokensById.forEach((tokens, id) => next.set(id, diffStats(tokens)));
        setDiffs(next);
      })
      .catch(error => {
        // Сбой расчёта не прячем: иначе журнал молча теряет статы отличий.
        if (!controller.signal.aborted) {
          setDiffs(new Map());
          reportError(error, 'history.diff', { silent: true });
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsDiffLoading(false);
      });
    return () => controller.abort();
  }, [open, historyItems, content]);

  // Главы после текущей, в которых уже есть текст: их план и саммари писались
  // по текущей версии и после отката могут разойтись с ней.
  const subsequentChapters = useMemo(() => {
    if (!currentBook) return [];
    return currentBook.chapters
      .filter(ch => ch.number > chapter.number && ch.content?.trim())
      .sort((a, b) => a.number - b.number);
  }, [currentBook, chapter.number]);

  /** Актуализация Библии сразу после отката — по кнопке в тосте. */
  const handleActualizeBible = async () => {
    const book = useBookStore.getState().currentBook;
    const target = book?.chapters.find(ch => ch.id === chapter.id);
    if (!book || !target) return;
    // «Мир» в режиме чата: актуализацию делает ручной этап, а не скрытый вызов
    // API — иначе бесплатный пресет тратил бы ключ из тоста об откате.
    if (launchWorldChannel(book) === 'external') {
      toast.info('Библию обновляет этап «Мир» в бесплатном чате — запустите его в чипсах пайплайна.');
      return;
    }
    try {
      await actualizeBible(book, [target]);
      showSuccess('Библия обновлена и синхронизирована');
    } catch (e) {
      showError(getErrorMessage(e, 'Ошибка обновления Библии'));
    }
  };

  // «Откатить» сначала открывает сравнение: мгновенной перезаписи больше нет.
  // Текст версии материализован заранее — диалог показывает его без чтения патча.
  const openRevertDialog = (snap: VersionSnapshot, text: string) => {
    onOpenChange(false);
    setRevertTarget({ snap, text });
  };

  const handleConfirmRevert = () => {
    if (!revertTarget) return;
    setIsReverting(true);
    try {
      revertChapterVersion(chapter.id, revertTarget.snap.id);
    } finally {
      setIsReverting(false);
      setRevertTarget(null);
    }

    if (subsequentChapters.length > 0) {
      showActionToast('Версия восстановлена', {
        description: 'Библию и последующие главы стоит перепроверить.',
        actionLabel: 'Обновить Библию',
        onAction: () => void handleActualizeBible(),
      });
    } else {
      showSuccess('Версия восстановлена. Библию стоит перепроверить.');
    }
  };

  return (
    <>
      <ModalShell
        open={open}
        onOpenChange={onOpenChange}
        size="md"
        title={
          <span className="flex items-center gap-2">
            <History className="h-4 w-4 text-primary" />
            История версий текста
          </span>
        }
        description={
          historyCount > 0
            ? `Хранятся последние 5 автоматических срезов: ${versionsLabel(historyCount)}. «Откатить» сначала покажет сравнение с текущим текстом`
            : 'Хранятся последние 5 автоматических срезов. «Откатить» сначала покажет сравнение с текущим текстом'
        }
      >
        <div className="my-3 max-h-72 space-y-2.5 overflow-y-auto pr-1 scrollbar-soft">
          {isHistoryLoading && historyItems.length === 0 ? (
            <div data-testid="chapter-history-loading">
              <p className="mb-2 flex items-center gap-1.5 text-2xs text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" />
                Загружаю журнал…
              </p>
              <HistorySkeleton />
            </div>
          ) : historyItems.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              История изменений пока пуста.
            </div>
          ) : (
            historyItems.map(({ snap, text }) => {
              const diff = diffs.get(snap.id);
              const available = text !== null;
              return (
                <div
                  key={snap.id}
                  data-testid="chapter-history-item"
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800"
                >
                  <div className="flex min-w-0 items-start gap-2">
                    <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                        {snap.description || 'Версия текста'}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
                        <span>{new Date(snap.timestamp).toLocaleTimeString()}</span>
                        <span>•</span>
                        <span>{countLabel(snap.wordCount, ['слово', 'слова', 'слов'])}</span>
                        {/* Источник среза: ручная правка, ответ агента или откат. */}
                        {snap.source && (
                          <span
                            data-testid="chapter-history-source"
                            className="rounded-md bg-zinc-100 px-1.5 py-0.5 font-medium text-muted-foreground dark:bg-zinc-800"
                          >
                            {SNAPSHOT_SOURCE_LABELS[snap.source]}
                          </span>
                        )}
                      </div>
                      {!available && (
                        <div className="mt-1 text-2xs font-medium text-warning">
                          Версия недоступна: цепочка журнала оборвана.
                        </div>
                      )}
                      {diff && (
                        <div className="mt-1 flex items-center gap-1.5 text-2xs font-semibold tabular-nums">
                          <span className="text-success dark:text-success">+{diff.added}</span>
                          <span className="text-danger dark:text-danger">−{diff.removed}</span>
                          <span className="font-normal text-muted-foreground">
                            слов к текущей
                          </span>
                        </div>
                      )}
                      {!diff && available && isDiffLoading && (
                        <div
                          data-testid="chapter-history-diff-loading"
                          className="mt-1 text-2xs text-muted-foreground"
                        >
                          Считаю различия…
                        </div>
                      )}
                    </div>
                  </div>

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!available}
                    onClick={() => {
                      if (text !== null) openRevertDialog(snap, text);
                    }}
                    title={available ? 'Сравнить версии и откатить' : 'Версия недоступна'}
                    className="h-7 shrink-0 gap-1 rounded-lg text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-primary" />
                    Откатить
                  </Button>
                </div>
              );
            })
          )}
        </div>
      </ModalShell>

      {/* Сравнение версий и подтверждение отката */}
      <VersionRevertDialog
        open={!!revertTarget}
        onOpenChange={next => {
          if (next || isReverting) return;
          setRevertTarget(null);
          // Возвращаемся к списку версий — можно выбрать другую.
          onOpenChange(true);
        }}
        chapter={chapter}
        snapshot={revertTarget?.snap ?? null}
        snapshotText={revertTarget?.text ?? ''}
        currentText={content}
        subsequentChapters={subsequentChapters}
        isReverting={isReverting}
        onConfirm={handleConfirmRevert}
      />
    </>
  );
};
