import React, { useEffect, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { SetupWizard } from './SetupWizard';
import { WorkSummaryDialog } from './WorkSummaryDialog';
import { ContinuationDialog } from './ContinuationDialog';
import { CreateSeriesDialog } from './CreateSeriesDialog';
import { SeriesOverviewDialog } from './SeriesOverviewDialog';
import { ContinueBookDialog } from './ContinueBookDialog';
import { ProjectCard } from './ProjectCard';
import { BriefDialog } from './BriefDialog';
import { requestContinuousAutoStart } from '../../hooks/continuousRunMode';
import { Book, BookKind, BookMetadata } from '../../types/book';
import { readBookById, refreshStorageStatus } from '../../utils/storage';
import { showSuccess } from '../../utils/toast';
import { useAsyncAction } from '../../hooks/useAsyncAction';
import {
  readBackupSnapshot,
  shouldRemindBackup,
  subscribeBackupChanges,
  type BackupReminderState,
} from '../../utils/backupReminder';
import { Button } from '../ui/button';
import { SegmentedControl } from '../ui/segmented-control';
import { ProjectsActionsMenu } from './ProjectsActionsMenu';
import { BackupReminderBanner, StorageHealthBanner } from './ProjectHealthBanners';
import { StorageStatusBar } from './StorageStatusBar';
import { BookOpen, Plus } from 'lucide-react';
import { ProjectsEmptyState } from './ProjectsEmptyState';
import { normalizeBookKind } from '../../data/workTypes';
import { useVolumePrefsStore } from '../../stores/useVolumePrefsStore';
import { confirmDeleteProject, duplicateBook, quickExportBook } from './projectCardActions';
import { isEmptyWizardDraftMeta } from './wizard/wizardDraft';
import { askConfirm } from '../../utils/confirmAction';
import { cn } from '@/lib/utils';
import { SectionHeader } from '../layout/SectionHeader';
import { SECTION_CONTAINER, SECTION_STACK } from '../layout/sectionChrome';
interface ProjectManagerProps {
  onBookSelected?: () => void;
  /** Открыть мастер «Импорт и экспорт» — на вкладке «Экспорт». */
  onOpenTransfer?: () => void;
  /** Открыть мастер сразу на вкладке «Импорт» (горячая клавиша ⌘I / Ctrl+I). */
  onOpenImport?: () => void;
  /** Открыть мастер на вкладке экспорта с предвыбранной книгой (быстрый экспорт с карточки). */
  onOpenExport?: () => void;
  /**
   * Запрос «создать книгу» из палитры команд (`open-new-book`). Мастер живёт
   * здесь, а команда приходит из раздела «Книги» — поэтому сигнал, а не подписка
   * на шину: к моменту доставки команды этот компонент мог ещё не смонтироваться.
   */
  openNewBook?: boolean;
  /** Сигнал отработан: мастер открыт, повторно открывать нечего. */
  onNewBookHandled?: () => void;
}

/** Сегменты списка проектов (PR-2). */
type KindFilter = BookKind | 'all';

/** Тип проекта: у старых записей поля нет — считаем книгой. */
function kindOf(meta: BookMetadata): BookKind {
  return normalizeBookKind(meta.kind);
}

export const ProjectManager: React.FC<ProjectManagerProps> = ({
  onBookSelected,
  onOpenTransfer,
  onOpenImport,
  onOpenExport,
  openNewBook,
  onNewBookHandled,
}) => {
  const bookList = useBookStore(state => state.bookList);
  const currentBook = useBookStore(state => state.currentBook);
  const storageStatus = useBookStore(state => state.storageStatus);
  const lastQuotaError = useBookStore(state => state.lastQuotaError);
  const lastStorageError = useBookStore(state => state.lastStorageError);
  const selectBook = useBookStore(state => state.selectBook);
  const deleteBook = useBookStore(state => state.deleteBook);
  const markBookCompleted = useBookStore(state => state.markBookCompleted);
  const clearBookCompleted = useBookStore(state => state.clearBookCompleted);
  const clearQuotaError = useBookStore(state => state.clearQuotaError);
  const clearStorageError = useBookStore(state => state.clearStorageError);
  // Объём в карточке книги — из метаданных индекса, в той же комбинации счётчиков,
  // что выбрана в футере редактора.
  const counterFormats = useVolumePrefsStore(state => state.formats);
  // Выбор книги — самый частый «тихий» отказ: без catch падение чтения документа
  // оставляло пользователя на списке без объяснений.
  const openBookAction = useAsyncAction({ scope: 'projects.select-book' });
  // Чтение закрытой книги (продолжение, быстрый экспорт) — тот же контракт.
  const readClosedBookAction = useAsyncAction({ scope: 'projects.read-closed-book' });

  const [isNewDialogOpen, setIsNewDialogOpen] = useState(false);
  const [wizardKind, setWizardKind] = useState<BookKind>('book');
  // Книга-черновик, в которую возвращается мастер: «Продолжить настройку».
  const [resumeBookId, setResumeBookId] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  // Диалоги саммари и продолжения: цель держим и при закрытии — иначе Radix
  // перерисовывает контент во время анимации выхода.
  const [summaryTarget, setSummaryTarget] = useState<string | null>(null);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  // «Замысел…» с карточки книги: та же карточка брифа, что была разделом полосы
  // справа в рабочей зоне, — теперь вход здесь, когда значок ушёл из полосы.
  const [isBriefOpen, setIsBriefOpen] = useState(false);
  const [continuationSource, setContinuationSource] = useState<{
    book: Book;
    summary?: string;
  } | null>(null);
  const [isContinuationOpen, setIsContinuationOpen] = useState(false);
  const [seriesSource, setSeriesSource] = useState<Book | null>(null);
  const [isSeriesOpen, setIsSeriesOpen] = useState(false);
  const [seriesOverviewSource, setSeriesOverviewSource] = useState<Book | null>(null);
  const [isSeriesOverviewOpen, setIsSeriesOverviewOpen] = useState(false);

  const bookCount = bookList.filter(m => kindOf(m) === 'book').length;
  const storyCount = bookList.filter(m => kindOf(m) === 'story').length;
  const collectionCount = bookList.filter(m => kindOf(m) === 'collection').length;
  const visibleBooks = bookList.filter(m => kindFilter === 'all' || kindOf(m) === kindFilter);
  // Мусор прежних сборок: книги-черновики без названия, жанра и текста. Строка
  // уборки видна только когда такие есть — иначе она сама становится шумом.
  const emptyDraftCount = bookList.filter(
    meta => !!meta.wizardDraft && isEmptyWizardDraftMeta(meta)
  ).length;

  /**
   * Производные данные карточки берём **из индекса**, а не из документов книг:
   * `completedAt`/`hasSummaries` пишутся при сохранении книги (`saveBookToStorage`),
   * поэтому список не читает полные документы и на большой библиотеке открывается
   * мгновенно. У записей, сохранённых до появления полей, индекс достраивается
   * один раз на boot (`backfillBookIndex`).
   */
  const cardInsights = (meta: BookMetadata): { completedAt?: number; hasSummaries: boolean } => ({
    completedAt: meta.completedAt,
    hasSummaries: meta.hasSummaries,
  });

  const openSummary = (id: string) => {
    setSummaryTarget(id);
    setIsSummaryOpen(true);
  };

  const [continueTarget, setContinueTarget] = useState<Book | null>(null);
  const [isContinueOpen, setIsContinueOpen] = useState(false);

  const openContinueBook = async (id: string) => {
    const full =
      useBookStore.getState().currentBook?.id === id
        ? useBookStore.getState().currentBook
        : await readBookById(id);
    if (!full || full.chapters.length === 0) return;
    setContinueTarget(full);
    setIsContinueOpen(true);
  };

  const openContinuation = async (id: string) => {
    const full =
      useBookStore.getState().currentBook?.id === id
        ? useBookStore.getState().currentBook
        : await readBookById(id);
    if (!full) return;
    setContinuationSource({ book: full });
    setIsContinuationOpen(true);
  };

  const openSeriesOverview = async (id: string) => {
    const full =
      useBookStore.getState().currentBook?.id === id
        ? useBookStore.getState().currentBook
        : await readBookById(id);
    if (!full) return;
    setSeriesOverviewSource(full);
    setIsSeriesOverviewOpen(true);
  };

  const openSeries = async (id: string) => {
    const full =
      useBookStore.getState().currentBook?.id === id
        ? useBookStore.getState().currentBook
        : await readBookById(id);
    if (!full || full.chapters.length === 0) return;
    setSeriesSource(full);
    setIsSeriesOpen(true);
  };

  /** Новый проект: мастер открывается с чистой формой, не с черновика. */
  const openWizard = (kind: BookKind) => {
    setResumeBookId(null);
    setWizardKind(kind);
    setIsNewDialogOpen(true);
  };

  /** Возврат в незавершённую настройку: поля и шаг придут из книги-черновика. */
  const resumeDraft = (meta: BookMetadata) => {
    setResumeBookId(meta.id);
    setWizardKind(kindOf(meta));
    setIsNewDialogOpen(true);
  };

  // «Создать книгу» из палитры команд: сигнал приходит пропсом (команда шины
  // могла обогнать монтирование списка книг), после открытия мастера сигнал
  // сбрасывается — повторный вход в раздел мастер не открывает.
  useEffect(() => {
    if (!openNewBook) return;
    setWizardKind('book');
    setIsNewDialogOpen(true);
    onNewBookHandled?.();
  }, [openNewBook, onNewBookHandled]);

  /** Удаление проекта: подтверждение спрашивает `confirmDeleteProject`. */
  const confirmDeleteBook = async (meta: BookMetadata) => {
    if (await confirmDeleteProject(meta)) deleteBook(meta.id);
  };

  /**
   * Завершённость книги — решение автора, а не награда за идеальный аудит:
   * пункт меню на карточке не зависит ни от сводки, ни от результата проверки.
   */
  const toggleCompleted = (meta: BookMetadata) => {
    if (meta.completedAt) {
      clearBookCompleted(meta.id);
      showSuccess(`«${meta.title}» больше не считается завершённой`);
      return;
    }
    markBookCompleted(meta.id);
    showSuccess(`«${meta.title}» отмечена завершённой`);
  };

  /**
   * Разовая уборка пустых черновиков мастера. Список необратим, поэтому
   * подтверждение — в модалке, а не в тихой строке: одна строка в интерфейсе,
   * одно решение автора.
   */
  const cleanupEmptyDrafts = async () => {
    const confirmed = await askConfirm({
      title: `Убрать пустые черновики мастера: ${emptyDraftCount}?`,
      description:
        'Это книги, у которых нет ни названия, ни жанра, ни единого слова текста. Восстановить их не получится.',
      confirmLabel: 'Убрать',
      danger: true,
    });
    if (!confirmed) return;
    const removed = useBookStore.getState().deleteEmptyWizardDrafts();
    if (removed > 0) showSuccess(`Убрано пустых черновиков: ${removed}`);
  };

  // Квота считается не на каждой мутации: обновляем её при открытии списка.
  useEffect(() => {
    void refreshStorageStatus();
  }, [bookList.length]);

  // Напоминание о бэкапе: пересчитываем при изменении объёма работы и после
  // каждой выгрузки (подписка), чтобы баннер исчезал без перемонтирования.
  const currentChapterCount = currentBook?.chapters.length ?? 0;
  const [backupReminder, setBackupReminder] = useState<BackupReminderState>(() =>
    shouldRemindBackup(readBackupSnapshot(), currentChapterCount)
  );
  useEffect(() => {
    const refresh = () =>
      setBackupReminder(
        shouldRemindBackup(
          readBackupSnapshot(),
          useBookStore.getState().currentBook?.chapters.length ?? 0
        )
      );
    refresh();
    return subscribeBackupChanges(refresh);
  }, [bookList.length, currentChapterCount]);

  // PR-3: ⌘I / Ctrl+I ведёт сразу на вкладку «Импорт» единого мастера.
  useEffect(() => {
    if (!onOpenImport) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        onOpenImport();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onOpenImport]);

  const handleWizardComplete = (book: Book, options: { startGeneration: boolean }) => {
    // Книга уже создана мастером; выбор асинхронный — ждём загрузку документа,
    // а затем уходим в рабочую зону (иначе она откроется без книги).
    void openBookAction.run(() =>
      selectBook(book.id).then(() => {
        if (options.startGeneration) requestContinuousAutoStart();
        if (onBookSelected) onBookSelected();
      })
    );
  };

  const handleSelect = (id: string) => {
    void openBookAction.run(() =>
      selectBook(id).then(() => {
        if (onBookSelected) onBookSelected();
      })
    );
  };

  const handleContinuationCreated = (book: Book, options: { startGeneration: boolean }) => {
    setIsContinuationOpen(false);
    setIsSummaryOpen(false);
    setSummaryTarget(null);
    // При автозапуске уходим в рабочую зону — там живёт непрерывный прогон.
    if (options.startGeneration) {
      requestContinuousAutoStart();
      if (onBookSelected) onBookSelected();
      return;
    }
    showSuccess(`Создана книга «${book.title}» — продолжение цикла`);
  };

  return (
    <div className={cn(SECTION_CONTAINER, SECTION_STACK)}>
      {/* Здоровье хранилища: квота, переполнение и любой сбой отложенной записи.
          Раньше неполадка записи (не квота) была видна только в консоли. */}
      {(lastQuotaError || lastStorageError || storageStatus.isNearQuota) && (
        <StorageHealthBanner
          storageStatus={storageStatus}
          lastQuotaError={lastQuotaError}
          lastStorageError={lastStorageError}
          onOpenExport={onOpenExport}
          onClearQuotaError={clearQuotaError}
          onClearStorageError={clearStorageError}
        />
      )}

      {/* Напоминание о резервной копии: только при превышении порога */}
      {backupReminder.shouldRemind && (
        <BackupReminderBanner
          reminder={backupReminder}
          onBackup={onOpenExport ?? onOpenTransfer}
        />
      )}

      {/* Шапка раздела — один `SectionHeader` на все пять разделов. */}
      <SectionHeader
        icon={BookOpen}
        title="Мои книги и рассказы"
        hint="Локальные литературные проекты, создаваемые с помощью циклов ИИ-агентов"
        actions={
          <>
            {/* Импорт/экспорт вынесены в единый мастер: пункт меню открывает его на
                «Экспорте», а ⌘I — сразу на «Импорте». Второй пункт — импорт чужой
                рукописи через `open-book-import`. */}
            <ProjectsActionsMenu onOpenTransfer={onOpenTransfer} />

            {/* Пустой список = одна primary-кнопка живёт в заглушке, шапка — outline. */}
            <Button
              onClick={() => openWizard('book')}
              variant={bookList.length === 0 ? 'outline' : 'default'}
              className="gap-1.5 text-xs"
            >
              <Plus className="w-4 h-4" /> Создать книгу
            </Button>
          </>
        }
      />

      {bookList.length === 0 ? (
      <div className="p-16 text-center bg-zinc-50 rounded-2xl bg-zinc-50/50 dark:bg-zinc-900/50">
          <div className="w-16 h-16 rounded-2xl bg-primary/10 dark:bg-primary/15 text-primary flex items-center justify-center mx-auto mb-4">
            <BookOpen className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-zinc-800 dark:text-zinc-200 mb-1">
            У вас пока нет ни одной книги
          </h3>
          <p className="text-xs text-muted-foreground max-w-md mx-auto mb-6">
            Создайте свою первую историю! Задайте жанр и синопсис, а ИИ-агенты помогут разработать Библию мира, структуру глав и захватывающий текст.
          </p>
          <Button onClick={() => openWizard('book')} className="gap-2 px-6">
            <Plus className="w-4 h-4" /> Создать первую книгу
          </Button>
        </div>
      ) : (
        <div className={SECTION_STACK}>
          {/* PR-2: сегмент «Книги | Рассказы | Все» — единственный способ рисовать таб. */}
          <SegmentedControl
            value={kindFilter}
            onChange={setKindFilter}
            options={[
              { id: 'book' as KindFilter, label: 'Книги', count: bookCount, countTestId: 'projects-count-books' },
              { id: 'story' as KindFilter, label: 'Рассказы', count: storyCount, countTestId: 'projects-count-stories' },
              {
                id: 'collection' as KindFilter,
                label: 'Сборники',
                count: collectionCount,
                countTestId: 'projects-count-collections',
                testId: 'projects-filter-collections',
              },
              { id: 'all' as KindFilter, label: 'Все', count: bookList.length, countTestId: 'projects-count-all' },
            ]}
            ariaLabel="Тип проекта"
            className="w-fit"
          />

          {emptyDraftCount > 0 && (
            <button
              type="button"
              data-testid="cleanup-empty-drafts"
              onClick={() => void cleanupEmptyDrafts()}
              className="w-fit rounded-full px-1 text-2xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-destructive hover:underline"
            >
              Убрать пустые черновики мастера: {emptyDraftCount}
            </button>
          )}

          {visibleBooks.length === 0 ? (
            <ProjectsEmptyState kind={kindFilter} onCreate={openWizard} />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {visibleBooks.map(bookMeta => {
                const isCurrent = currentBook?.id === bookMeta.id;
                const insights = cardInsights(bookMeta);
                return (
                  <ProjectCard
                    key={bookMeta.id}
                    book={bookMeta}
                    isCurrent={isCurrent}
                    kind={kindOf(bookMeta)}
                    storyCount={bookMeta.storyCount}
                    isCompleted={Boolean(insights.completedAt)}
                    canSummarize={insights.hasSummaries}
                    hasSynopsis={Boolean(bookMeta.synopsis?.trim())}
                    counterFormats={counterFormats}
                    wizardDraft={bookMeta.wizardDraft}
                    onResumeDraft={() => resumeDraft(bookMeta)}
                    onOpen={() => handleSelect(bookMeta.id)}
                    onOpenSummary={() => openSummary(bookMeta.id)}
                    onOpenBrief={() => setIsBriefOpen(true)}
                    onPrepareContinuation={() =>
                      void readClosedBookAction.run(() => openContinuation(bookMeta.id))
                    }
                    onCreateSeries={() =>
                      void readClosedBookAction.run(() => openSeries(bookMeta.id))
                    }
                    onOpenSeries={() =>
                      void readClosedBookAction.run(() => openSeriesOverview(bookMeta.id))
                    }
                    onContinueBook={() =>
                      void readClosedBookAction.run(() => openContinueBook(bookMeta.id))
                    }
                    onQuickExport={format =>
                      void readClosedBookAction.run(() => quickExportBook(bookMeta.id, format))
                    }
                    onDelete={() => {
                      void confirmDeleteBook(bookMeta);
                    }}
                    onDuplicate={() => {
                      void duplicateBook(bookMeta);
                    }}
                    onToggleCompleted={() => toggleCompleted(bookMeta)}
                    onOpenTransfer={() => (onOpenExport ?? onOpenTransfer)?.()}
                  />
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Индикатор памяти браузера: реальные usage/quota из navigator.storage.estimate() */}
      <StorageStatusBar
        status={storageStatus}
        bookCount={bookCount}
        storyCount={storyCount}
        bookId={currentBook?.id ?? bookList[0]?.id ?? null}
      />

      <SetupWizard
        open={isNewDialogOpen}
        onOpenChange={next => {
          setIsNewDialogOpen(next);
          if (!next) setResumeBookId(null);
        }}
        onComplete={handleWizardComplete}
        bookKind={wizardKind}
        resumeBookId={resumeBookId}
        onResumeDraft={setResumeBookId}
      />

      <WorkSummaryDialog
        open={isSummaryOpen}
        onOpenChange={setIsSummaryOpen}
        bookId={summaryTarget}
        onRequestContinuation={(book, summaryText) => {
          // Диалоги не вкладываем: саммари закрывается, открывается продолжение.
          setIsSummaryOpen(false);
          setContinuationSource({ book, summary: summaryText });
          setIsContinuationOpen(true);
        }}
      />

      <BriefDialog open={isBriefOpen} onOpenChange={setIsBriefOpen} />

      <ContinueBookDialog
        open={isContinueOpen}
        onOpenChange={setIsContinueOpen}
        book={continueTarget}
        onStarted={(id, firstChapterId) => {
          setIsContinueOpen(false);
          void openBookAction.run(() =>
            selectBook(id).then(() => {
              // `selectBook` восстанавливает прежнюю главу; продолжаем с
              // первой новой, иначе автор снова увидит начало рукописи.
              useBookStore.getState().setActiveChapter(firstChapterId);
              if (onBookSelected) onBookSelected();
            })
          );
        }}
      />

      <ContinuationDialog
        open={isContinuationOpen}
        onOpenChange={setIsContinuationOpen}
        sourceBook={continuationSource?.book ?? null}
        summaryText={continuationSource?.summary}
        onCreated={handleContinuationCreated}
      />

      <SeriesOverviewDialog
        open={isSeriesOverviewOpen}
        onOpenChange={setIsSeriesOverviewOpen}
        book={seriesOverviewSource}
      />

      <CreateSeriesDialog
        open={isSeriesOpen}
        onOpenChange={setIsSeriesOpen}
        sourceBook={seriesSource}
        onCreated={books => {
          setIsSeriesOpen(false);
          showSuccess(
            books.length === 1
              ? `Создана книга «${books[0].title}»`
              : `Создана серия: ${books.length} книги рядом с оригиналом`
          );
        }}
      />

    </div>
  );
};
