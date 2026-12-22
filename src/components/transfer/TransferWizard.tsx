import React, { useEffect, useRef, useState } from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { CopyButton } from '../ui/copy-button';
import { Badge } from '../ui/badge';
import { Textarea } from '../ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { Switch } from '../ui/switch';
import { SegmentedControl } from '../ui/segmented-control';
import { BookPicker } from './BookPicker';
import { BooksImportCollisions } from './BooksImportCollisions';
import { ImportDropZone } from './ImportDropZone';
import { useBookStore } from '../../stores/useBookStore';
import { Book } from '../../types/book';
import {
  buildManuscriptExport,
  buildManuscriptExportWithAssets,
  type ManuscriptArtifact,
  type ManuscriptFormat,
} from '../../utils/manuscriptExport';
import { BRAND } from '../../utils/brand';
import { downloadArtifact, slugifyTitle } from '../../utils/exportHelpers';
import { markBackupDone } from '../../utils/backupReminder';
import { symbolsLabel } from '../../utils/pluralize';
import { getBookById, withBookHistories } from '../../utils/storage';
import { showError, showSuccess } from '../../utils/toast';
import { getErrorMessage } from '../../utils/errors';
import { analyzeTextHygiene } from '../../utils/textHygiene';
import {
  requiresProofreading,
  resolveHumanizationLevel,
} from '../../utils/humanizationLevel';
import {
  AGENTS_BACKUP_FORMAT,
  AGENTS_BACKUP_VERSION,
  BOOK_BACKUP_FORMAT,
  BOOK_BACKUP_VERSION,
  BOOKS_BACKUP_FORMAT,
  BOOKS_BACKUP_VERSION,
  WORKSPACE_BACKUP_FORMAT,
  WORKSPACE_BACKUP_VERSION,
  detectImport,
  exportAgentsBackupJson,
  collectBookAssets,
  exportBookBackupJson,
  exportBooksJson,
  exportWorkspaceJson,
  findBooksImportCollisions,
  importAgentsJson,
  importLibraryOverlayJson,
  importBookJson,
  importBooksJson,
  importWorkspaceJson,
  type BooksImportCollision,
  type BooksImportCollisionStrategy,
  type ImportDetection,
  type TransferExtrasSelection,
} from '../../utils/workspaceTransfer';
import { cn } from '@/lib/utils';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronRight,
  Database,
  Download,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { EXPORT_CARDS, type ExportKind } from './exportCards';
import {
  FILE_DOWNLOAD_DELAY_MS,
  FORMATS,
  IMPORT_KIND_LABELS,
  PACK_MODES,
  type PackMode,
  type TransferTab,
} from './transferConstants';
import { delay, normalizeTab } from './transferUtils';
import { emitAppCommand } from '../../utils/commandBus';
import { askConfirm } from '../../utils/confirmAction';
import { getExportVariants } from '../../utils/uiPrefs';

export type { ExportKind } from './exportCards';
export type { TransferTab };

/** Лимит JSON-файла импорта до чтения в память. */
const MAX_IMPORT_JSON_BYTES = 64 * 1024 * 1024;

export interface TransferWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Вкладка, открываемая по умолчанию (экспорт). */
  initialTab?: TransferTab;
  /** Карточка экспорта, которую нужно предвыбрать (например, рукопись из палитры). */
  initialExportKind?: ExportKind;
}

/**
 * Мастер «Импорт и экспорт»: единая точка выгрузки рукописи/бэкапов и загрузки
 * JSON. Заменяет разрозненные кнопки в шапке, менеджере проектов и агентах.
 */
export const TransferWizard: React.FC<TransferWizardProps> = ({
  open,
  onOpenChange,
  initialTab = 'export',
  initialExportKind,
}) => {
  const currentBook = useBookStore(state => state.currentBook);
  const bookList = useBookStore(state => state.bookList);

  const [tab, setTab] = useState<TransferTab>(() => normalizeTab(initialTab));
  const [selected, setSelected] = useState<Set<ExportKind>>(
    new Set<ExportKind>([initialExportKind ?? 'manuscript'])
  );
  const [focusKind, setFocusKind] = useState<ExportKind>(initialExportKind ?? 'manuscript');
  const [format, setFormat] = useState<ManuscriptFormat>('markdown');
  const [includeBible, setIncludeBible] = useState(false);
  // Вариантные главы: экспертный параметр из настроек (не в основном сценарии).
  const [includeVariants, setIncludeVariants] = useState(() => getExportVariants());
  // Печать/PDF: выбор «со сносками / без сносок» — по умолчанию со сносками.
  const [printFootnotes, setPrintFootnotes] = useState(true);
  // Предпросмотр свёрнут по умолчанию и при каждом открытии мастера.
  const [previewOpen, setPreviewOpen] = useState(false);

  // Выбор книг и упаковка (для карточки «Книги (резервная копия)»).
  const [selectedBookIds, setSelectedBookIds] = useState<Set<string>>(new Set());
  const [packMode, setPackMode] = useState<PackMode>('single');
  // Дополнительные данные уровня пространства (тумблеры).
  const [extras, setExtras] = useState({ settings: false, preferences: false, journal: false });

  const [importText, setImportText] = useState('');
  const [pendingJson, setPendingJson] = useState<string | null>(null);
  const [detection, setDetection] = useState<ImportDetection | null>(null);
  /** Совпадения набора книг с библиотекой и выбранная стратегия: есть
   *  совпадения — «Обновить» по умолчанию, нет — блок не рисуется. */
  const [collisions, setCollisions] = useState<BooksImportCollision[]>([]);
  const [collisionStrategy, setCollisionStrategy] =
    useState<BooksImportCollisionStrategy>('copy');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /**
   * Подтверждение выгрузки без вычитки в режиме «строго». Живёт в диалоге и
   * сбрасывается при его закрытии: это осознанное действие на один раз, а не
   * настройка.
   */
  const [strictExportConfirmed, setStrictExportConfirmed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // При каждом открытии возвращаем мастер в стартовое состояние по пропсам.
  useEffect(() => {
    if (!open) return;
    setTab(normalizeTab(initialTab));
    const kinds: ExportKind[] = initialExportKind ? [initialExportKind] : ['manuscript'];
    setSelected(new Set<ExportKind>(kinds));
    setFocusKind(initialExportKind ?? 'manuscript');
    setStatus(null);
    setError(null);
    setPackMode('single');
    setExtras({ settings: false, preferences: false, journal: false });
    setPreviewOpen(false);
    setPrintFootnotes(true);
    setIncludeVariants(getExportVariants());
    // По умолчанию отмечаем открытую книгу (или первую в списке).
    const store = useBookStore.getState();
    const initialBookId = store.currentBook?.id ?? store.bookList[0]?.id;
    setSelectedBookIds(new Set(initialBookId ? [initialBookId] : []));
  }, [open, initialTab, initialExportKind]);

  /**
   * Полные документы выбранных книг (даже если книга закрыта).
   * Синхронный вариант — для предпросмотра: он собирается в рендере, где
   * асинхронность недоступна (данные берутся из in-memory кэша хранения).
   */
  const selectedBooksSync = (): Book[] =>
    bookList
      .filter(meta => selectedBookIds.has(meta.id))
      .map(meta => (currentBook?.id === meta.id ? currentBook : getBookById(meta.id)))
      .filter((book): book is Book => !!book);

  /**
   * Путь выгрузки: те же книги, но с полными журналами версий — в документе из
   * записей у главы только «хвост» цепочки срезов.
   */
  const loadSelectedBooks = async (): Promise<Book[]> => withBookHistories(selectedBooksSync());

  // Extras — данные уровня пространства: доступны, когда их есть куда положить
  // (полный бэкап всегда один файл, а при упаковке книг «по файлу» их нет).
  const extrasEnabled = !(packMode === 'perFile' && !selected.has('workspace'));
  const extrasSelection: TransferExtrasSelection = extrasEnabled
    ? { settings: extras.settings, preferences: extras.preferences, journal: extras.journal }
    : {};

  /** Список файлов к выгрузке по текущему выбору карточек/форматов/упаковки. */
  const buildOutgoingFiles = async (): Promise<ManuscriptArtifact[]> => {    const files: ManuscriptArtifact[] = [];

    if (selected.has('manuscript') && currentBook) {
      // С картинками: иллюстрации и обложка едут в артефакт (HTML/FB2/EPUB).
      files.push(
        await buildManuscriptExportWithAssets(currentBook, format, {
          includeBible,
          includeVariants,
        })
      );
    }

    if (selected.has('book')) {
      const books = await loadSelectedBooks();
      // Вложения читаются один раз на все книги: обложки и иллюстрации должны
      // восстанавливаться вместе с текстом, а не битыми `assetId`.
      const assets = await collectBookAssets(books);
      const assetsFor = (bookId: string) => assets.filter(asset => asset.bookId === bookId);
      if (packMode === 'perFile') {
        const withIndex = books.length > 1;
        books.forEach((book, i) => {
          files.push({
            content: exportBookBackupJson(book, { assets: assetsFor(book.id) }),
            filename: `${slugifyTitle(book, { index: withIndex ? i + 1 : 0 })}.backup.json`,
            mime: 'application/json',
          });
        });
      } else if (books.length === 1) {
        files.push({
          content: exportBookBackupJson(books[0], {
            extras: extrasSelection,
            assets: assetsFor(books[0].id),
          }),
          filename: `${slugifyTitle(books[0])}.backup.json`,
          mime: 'application/json',
        });
      } else {
        files.push({
          content: exportBooksJson(books, { extras: extrasSelection, assets }),
          filename: `${BRAND.slug}-books-backup.json`,
          mime: 'application/json',
        });
      }
    }

    if (selected.has('agents')) {
      files.push({
        content: exportAgentsBackupJson(),
        filename: `${BRAND.slug}-agents.json`,
        mime: 'application/json',
      });
    }

    if (selected.has('workspace')) {
      files.push({
        content: await exportWorkspaceJson({ extras: extrasSelection }),
        filename: `${BRAND.slug}-workspace-backup.json`,
        mime: 'application/json',
      });
    }

    return files;
  };

  /**
   * Печать / PDF через HTML-шаблон: без тяжёлой зависимости и без «настоящего»
   * PDF-генератора. Открывается отдельная вкладка с готовой рукописью; системный
   * диалог печати сохраняет её в PDF. Кириллица остаётся текстом, не картинкой.
   */
  const printManuscript = async () => {
    if (!currentBook) return;
    const artifact = await buildManuscriptExportWithAssets(currentBook, 'html', {
      includeBible,
      includeVariants,
      includeFootnotes: printFootnotes,
    });
    const win = window.open('', '_blank');
    if (!win) return;
    win.document.open();
    win.document.write(artifact.content ?? '');
    win.document.close();
    setTimeout(() => win.print(), 300);
  };

  const toggleKind = (kind: ExportKind) => {
    setFocusKind(kind);
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(kind)) {
        // Оставляем минимум одну карточку выбранной.
        if (next.size > 1) next.delete(kind);
      } else {
        next.add(kind);
      }
      return next;
    });
  };

  /**
   * Гейт выгрузки рукописи.
   *
   * 1. Гигиена текста: иероглифы, артефакты чата и невидимые символы в русской
   *    рукописи — почти всегда сбой модели. Молча выгружать такое нельзя.
   * 2. Режим «строго»: выгрузка рукописи требует явного подтверждения, что
   *    автор понимает — корректор не прогонялся автоматически.
   */
  const manuscriptExportIssues = (): string | null => {
    if (focusKind !== 'manuscript' || !currentBook) return null;
    const issues = new Map<string, number>();
    for (const chapter of currentBook.chapters) {
      for (const issue of analyzeTextHygiene(chapter.content ?? '')) {
        issues.set(issue.kind, (issues.get(issue.kind) ?? 0) + issue.count);
      }
    }
    if (issues.size === 0) return null;
    const names: Record<string, string> = {
      cjk: 'иероглифы',
      homoglyph: 'латинские двойники',
      invisible: 'невидимые символы',
      'chat-artifact': 'артефакты чата',
      spacing: 'двойные пробелы',
    };
    const summary = [...issues.entries()]
      .map(([kind, count]) => `${names[kind] ?? kind}: ${count}`)
      .join(', ');
    return `Перед выгрузкой проверьте гигиену текста (${summary}). Откройте «Гигиена текста» в редакторе или исправьте вручную.`;
  };

  const handleDownload = async () => {
    setError(null);
    const hygieneError = manuscriptExportIssues();
    if (hygieneError) {
      setError(hygieneError);
      showError(hygieneError);
      return;
    }
    if (
      focusKind === 'manuscript' &&
      currentBook &&
      requiresProofreading(resolveHumanizationLevel(currentBook)) &&
      !strictExportConfirmed
    ) {
      setError(
        'Режим «строго»: выгрузите рукопись через корректора (кнопка «Вычитать главу») или подтвердите выгрузку без вычитки.'
      );
      return;
    }
    if (selected.has('book') && selectedBookIds.size === 0) {
      setError('Выберите хотя бы одну книгу для выгрузки.');
      return;
    }
    const files = await buildOutgoingFiles();
    if (files.length === 0) {
      setError('Нечего выгружать: откройте книгу или выберите другой тип.');
      return;
    }
    const incomplete: string[] = [];
    if (selected.has('workspace')) {
      const workspaceFile = files.find(file => file.filename === `${BRAND.slug}-workspace-backup.json`);
      if (workspaceFile?.content) {
        try {
          const parsed = JSON.parse(workspaceFile.content) as {
            manifest?: { missingBooks?: Array<{ title?: string }> };
          };
          const missing = parsed.manifest?.missingBooks ?? [];
          if (missing.length > 0) {
            incomplete.push(
              `нечитаемые книги: ${missing
                .map(item => item.title || 'без названия')
                .join(', ')}`
            );
          }
        } catch {
          /* предпросмотр не должен ломать выгрузку */
        }
      }
    }
    if (selected.has('book')) {
      const unreadableSelected = [...selectedBookIds].filter(id => !getBookById(id));
      if (unreadableSelected.length > 0) {
        const titles = unreadableSelected.map(
          id => bookList.find(meta => meta.id === id)?.title ?? id
        );
        incomplete.push(`нечитаемые выбранные книги: ${titles.join(', ')}`);
      }
    }
    if (incomplete.length > 0) {
      const proceed = await askConfirm({
        title: 'Копия получится неполной',
        description: `${incomplete.join('; ')}. Файл будет содержать только доступные книги. Продолжить выгрузку?`,
        confirmLabel: 'Выгрузить доступное',
        cancelLabel: 'Отмена',
        danger: true,
      });
      if (!proceed) {
        setError(`Выгрузка отменена: ${incomplete.join('; ')}`);
        return;
      }
      setError(null);
    }
    for (let i = 0; i < files.length; i += 1) {
      downloadArtifact(files[i]);
      if (files.length > 1) await delay(FILE_DOWNLOAD_DELAY_MS);
    }
    // Бэкап книг/пространства закрывает напоминание в «Проектах»: фиксируем
    // момент выгрузки и объём текущей книги (по нему считается «глав назад»).
    if (selected.has('book') || selected.has('workspace')) {
      markBackupDone(useBookStore.getState().currentBook?.chapters.length ?? 0);
    }
    showSuccess(files.length === 1 ? 'Файл выгружен' : `Выгружено файлов: ${files.length}`);
  };

  /**
   * Предпросмотр — только для текстовых артефактов. Полный бэкап, промпты и
   * многофайловая выгрузка книг слишком объёмны, EPUB — бинарный архив.
   */
  const buildPreviewArtifact = (): ManuscriptArtifact | null => {
    if (focusKind === 'manuscript') {
      return currentBook
        ? buildManuscriptExport(currentBook, format, { includeBible, includeVariants })
        : null;
    }
    const books = selectedBooksSync();
    if (packMode === 'perFile' || books.length !== 1) return null;
    return {
      content: exportBookBackupJson(books[0], { extras: extrasSelection }),
      filename: `${slugifyTitle(books[0])}.backup.json`,
      mime: 'application/json',
    };
  };

  const previewAvailable =
    tab === 'export' &&
    (focusKind === 'manuscript'
      ? Boolean(currentBook)
      : focusKind === 'book' &&
        packMode !== 'perFile' &&
        selectedBookIds.size === 1 &&
        selectedBooksSync().length === 1);
  const previewIsBinary =
    tab === 'export' && focusKind === 'manuscript' && format === 'epub' && Boolean(currentBook);
  // Тяжёлая сборка артефакта — только после раскрытия предпросмотра.
  const previewArtifact =
    previewOpen && previewAvailable ? buildPreviewArtifact() : null;

  const previewNote = (): string | null => {
    if (focusKind === 'workspace') {
      return 'Полный бэкап объёмный — предпросмотр не показывается. Файл соберётся при скачивании.';
    }
    if (focusKind === 'agents') {
      return 'JSON с промптами агентов скачается целиком — предпросмотр не требуется.';
    }
    if (focusKind === 'book') {
      return selectedBookIds.size > 1
        ? 'Выбрано несколько книг — предпросмотр не показывается. Файлы соберутся при скачивании.'
        : 'Выберите книгу, чтобы увидеть предпросмотр.';
    }
    return null;
  };

  /** Разбирает JSON и показывает сводку — применение отдельной кнопкой. */
  const prepareImport = (raw: string) => {
    setStatus(null);
    setError(null);
    const trimmed = raw.trim();
    setImportText(raw);
    if (!trimmed) {
      setPendingJson(null);
      setDetection(null);
      return;
    }
    const result = detectImport(trimmed);
    setPendingJson(trimmed);
    setDetection(result);
    // Совпадения ищем только для набора книг: у остальных конвертов своего
    // выбора стратегии нет, и лишний блок в шаге импорта был бы шумом.
    const found = result.kind === 'books' && !result.error ? findBooksImportCollisions(trimmed) : [];
    setCollisions(found);
    setCollisionStrategy(found.length > 0 ? 'update' : 'copy');
    if (result.error) setError(result.error);
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_IMPORT_JSON_BYTES) {
      setError('Файл слишком большой для импорта (максимум 64 МиБ).');
      return;
    }
    const reader = new FileReader();
    reader.onload = event => {
      const content = event.target?.result;
      if (typeof content === 'string') prepareImport(content);
    };
    reader.onerror = () => setError('Не удалось прочитать файл');
    reader.onabort = () => setError('Чтение файла прервано');
    reader.readAsText(file);
  };

  const applyImport = () => {
    if (!pendingJson || !detection || detection.error) return;
    setBusy(true);
    setStatus(null);
    setError(null);
    try {
      const result =
        detection.kind === 'workspace'
          ? importWorkspaceJson(pendingJson)
          : detection.kind === 'books'
            ? importBooksJson(pendingJson, { onCollision: collisionStrategy })
            : detection.kind === 'book'
              ? importBookJson(pendingJson)
              : detection.kind === 'agents'
                ? importAgentsJson(pendingJson)
                : detection.kind === 'library'
                  ? // Оверлей Библиотеки: сливаем с текущим, чтобы не затереть
                    // то, что уже настроено на этой машине.
                    importLibraryOverlayJson(pendingJson, { mode: 'merge' })
                  : { success: false, error: 'Неизвестный тип файла' };

      if (!result.success) {
        setError(result.error || 'Не удалось импортировать данные');
        return;
      }
      setStatus(`${detection.summary}. Готово: ${result.summary ?? 'данные загружены'}.`);
      setImportText('');
      setPendingJson(null);
      setDetection(null);
      setCollisions([]);
      showSuccess('Импорт завершён');
    } catch (e) {
      setError(getErrorMessage(e) || 'Ошибка импорта');
    } finally {
      setBusy(false);
    }
  };

  const clearImport = () => {
    setImportText('');
    setPendingJson(null);
    setDetection(null);
    setCollisions([]);
    setCollisionStrategy('copy');
    setStatus(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const switchTab = (next: TransferTab) => {
    setTab(next);
    setStatus(null);
    setError(null);
  };

  const footer =
    tab === 'export' ? (
      <div className="flex w-full flex-wrap items-center justify-end gap-2 [&>button]:shrink-0">
        <Button variant="ghost" onClick={() => onOpenChange(false)} className="rounded-xl text-xs">
          Закрыть
        </Button>
        {focusKind === 'manuscript' &&
          currentBook &&
          requiresProofreading(resolveHumanizationLevel(currentBook)) && (
            <label className="mr-auto flex items-center gap-2 text-2xs text-muted-foreground">
              <Switch
                checked={strictExportConfirmed}
                onCheckedChange={setStrictExportConfirmed}
                aria-label="Выгрузить без вычитки корректором"
              />
              Режим «строго»: выгрузить без вычитки корректором
            </label>
          )}
        <Button
          onClick={() => void handleDownload()}
          className="gap-1.5 rounded-xl bg-primary text-xs text-primary-foreground hover:bg-primary/90"
        >
          <Download className="h-3.5 w-3.5" /> Скачать{selected.size > 1 ? ` (${selected.size})` : ''}
        </Button>
      </div>
    ) : (
      <div className="flex w-full flex-wrap items-center justify-end gap-2 [&>button]:shrink-0">
        <Button variant="ghost" onClick={() => onOpenChange(false)} className="rounded-xl text-xs">
          Закрыть
        </Button>
        <Button
          onClick={applyImport}
          disabled={!detection || !!detection.error || busy}
          className="gap-1.5 rounded-xl bg-primary text-xs text-primary-foreground hover:bg-primary/90"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Upload className="h-3.5 w-3.5" />
          )}
          Применить импорт
        </Button>
      </div>
    );

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="3xl"
      icon={<Download className="h-5 w-5" />}
      title="Загрузить или сохранить"
      description="Сохраните рукопись и копии в файл или загрузите данные обратно."
      footer={footer}
    >
      <div className="space-y-5">
        {/* Переключатель Экспорт / Импорт — каноническая полоса, не ручная. */}
        <SegmentedControl
          value={tab}
          onChange={switchTab}
          ariaLabel="Сохранить в файл или загрузить рукопись"
          fill
          options={[
            { id: 'export', label: 'Сохранить в файл', icon: <Download className="h-3.5 w-3.5" /> },
            { id: 'import', label: 'Загрузить рукопись', icon: <Upload className="h-3.5 w-3.5" /> },
          ]}
        />

        {tab === 'export' ? (
          <div className="space-y-4">
            {/* Карточки типов выгрузки */}
            <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-2">
              {EXPORT_CARDS.map(card => {
                const Icon = card.icon;
                const isSelected = selected.has(card.id);
                const isFocused = focusKind === card.id;
                const disabled = card.needsBook && !currentBook;
                return (
                  <div key={card.id} className="space-y-1">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleKind(card.id)}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-2xl border p-3 text-left transition-all',
                        disabled
                          ? 'cursor-not-allowed border-zinc-200/70 bg-zinc-50/60 opacity-60 dark:border-zinc-800 dark:bg-zinc-900/40'
                          : isSelected
                            ? 'border-primary/25 bg-primary/10 dark:border-primary/30 dark:bg-primary/15'
                            : 'border-zinc-200/80 bg-white hover:border-primary/25 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-primary/30 dark:hover:bg-zinc-800/60',
                        isFocused && isSelected && 'ring-1 ring-primary dark:ring-primary'
                      )}
                    >
                      <span
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
                          isSelected
                            ? 'bg-primary/10 text-primary'
                            : 'bg-zinc-100 text-muted-foreground dark:bg-zinc-800 dark:text-muted-foreground'
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                          {card.title}
                        </span>
                        <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
                          {disabled ? 'Откройте книгу, чтобы выгрузить' : card.description}
                        </span>
                      </span>
                      {isSelected && (
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary dark:text-primary" />
                      )}
                    </button>

                    {/* «Что внутри» — состав выгрузки, раскрывается по запросу. */}
                    <details className="group/contains">
                      <summary className="ml-1 inline-flex cursor-pointer list-none items-center gap-1 text-2xs font-medium text-muted-foreground transition-colors marker:hidden hover:text-primary [&::-webkit-details-marker]:hidden dark:text-muted-foreground dark:hover:text-primary">
                        <ChevronRight className="h-3.5 w-3.5 transition-transform group-open/contains:rotate-90" />
                        Что внутри
                      </summary>
                      <ul className="mt-1 space-y-1 rounded-2xl bg-zinc-50 px-3 py-2 dark:bg-zinc-900/60">
                        {card.contains.map(item => (
                          <li
                            key={item}
                            className="flex items-start gap-1.5 text-2xs leading-snug text-muted-foreground dark:text-muted-foreground"
                          >
                            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-primary/10" />
                            <span className="min-w-0 font-mono">{item}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </div>
                );
              })}
            </div>

            {/* Структура данных: только у JSON-выгрузок; рукописи она не нужна. */}
            {focusKind !== 'manuscript' && (
            <details className="group/schema rounded-2xl border border-zinc-200/80 bg-white dark:border-zinc-800 dark:bg-zinc-900">
              <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-3 text-xs font-semibold text-zinc-700 marker:hidden [&::-webkit-details-marker]:hidden dark:text-zinc-200">
                <Database className="h-3.5 w-3.5 shrink-0 text-primary" />
                Структура данных
                <span className="ml-auto shrink-0 text-2xs font-normal text-muted-foreground">
                  версии и поля выгрузок
                </span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-open/schema:rotate-90" />
              </summary>
              <div className="space-y-2.5 border-t border-zinc-200/80 px-3.5 py-3 dark:border-zinc-800">
                <p className="text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
                  У каждого JSON-бэкапа — свой конверт: <span className="font-mono">format</span> (тип
                  файла), <span className="font-mono">version</span> (версия схемы) и{' '}
                  <span className="font-mono">exportedAt</span> (когда выгружено). Полезная нагрузка
                  лежит в отдельном поле: <span className="font-mono">book</span>,{' '}
                  <span className="font-mono">books</span>, <span className="font-mono">agents</span>{' '}
                  или <span className="font-mono">pipelines</span>. Дополнительные данные (настройки,
                  тема, журнал) — аддитивные поля <span className="font-mono">settings</span>,{' '}
                  <span className="font-mono">preferences</span> и{' '}
                  <span className="font-mono">journal</span>. Импорт понимает и конверт, и «сырые» JSON
                  прошлых версий — старые файлы продолжают загружаться.
                </p>
                <ul className="space-y-1">
                  {[
                    {
                      name: 'Рукопись',
                      text: 'текстовый файл (MD/TXT/HTML/FB2) или EPUB — без конверта, для чтения и печати',
                    },
                    {
                      name: BOOK_BACKUP_FORMAT,
                      text: `v${BOOK_BACKUP_VERSION} · book: одна книга целиком`,
                    },
                    {
                      name: BOOKS_BACKUP_FORMAT,
                      text: `v${BOOKS_BACKUP_VERSION} · books: несколько книг в одном файле`,
                    },
                    {
                      name: AGENTS_BACKUP_FORMAT,
                      text: `v${AGENTS_BACKUP_VERSION} · agents + шаблоны мастерской: промпты и настройки агентов`,
                    },
                    {
                      name: WORKSPACE_BACKUP_FORMAT,
                      text: `v${WORKSPACE_BACKUP_VERSION} · books, agents, pipelines, library, stats, шаблоны мастерской`,
                    },
                  ].map(row => (
                    <li
                      key={row.name}
                      className="flex flex-wrap items-baseline gap-1.5 rounded-xl bg-zinc-50 px-2.5 py-1.5 text-2xs leading-snug dark:bg-zinc-900/60"
                    >
                      <span className="font-mono font-semibold text-primary dark:text-primary">
                        {row.name}
                      </span>
                      <span className="text-muted-foreground dark:text-muted-foreground">{row.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
            )}

            {/* Параметры рукописи */}
            {selected.has('manuscript') && (
              <div className="space-y-3 rounded-2xl border border-zinc-200/80 p-3.5 dark:border-zinc-800">
                <div
                  role="radiogroup"
                  aria-label="Формат рукописи"
                  className="grid grid-cols-2 gap-2 sm:grid-cols-3"
                >
                  {FORMATS.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={format === item.id}
                      data-testid={`export-format-${item.id}`}
                      onClick={() => setFormat(item.id)}
                      className={cn(
                        'flex min-h-[56px] w-full flex-col justify-center rounded-xl border px-3 py-2 text-left transition-colors',
                        format === item.id
                          ? 'border-primary/40 bg-primary/10 dark:border-primary/30 dark:bg-primary/15'
                          : 'border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800'
                      )}
                    >
                      <span className="block text-2xs font-semibold text-zinc-800 dark:text-zinc-100">
                        {item.label}
                      </span>
                      <span className="block text-2xs leading-snug text-muted-foreground">
                        {item.hint}
                      </span>
                    </button>
                  ))}
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 text-xs text-zinc-600 dark:text-zinc-300">
                  <Switch checked={includeBible} onCheckedChange={setIncludeBible} />
                  Включить Библию мира (персонажи, локации, предметы, сюжеты)
                </label>
              </div>
            )}

            {/* Печать / PDF — отдельный путь, а не ещё один формат в сетке. */}
            {selected.has('manuscript') && (
              <div
                data-testid="export-print-block"
                className="space-y-3 rounded-2xl border border-zinc-200/80 p-3.5 dark:border-zinc-800"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                      Печать или PDF
                    </div>
                    <p className="mt-0.5 text-2xs leading-snug text-muted-foreground">
                      Откроет рукопись в новой вкладке и системный диалог печати.
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void printManuscript()}
                    data-testid="export-print-pdf"
                    className="h-8 shrink-0 rounded-xl text-2xs"
                  >
                    Печать / PDF…
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-2xs font-medium text-muted-foreground">Сноски:</span>
                  <SegmentedControl
                    value={printFootnotes ? 'with' : 'without'}
                    onChange={value => setPrintFootnotes(value === 'with')}
                    ariaLabel="Сноски при печати"
                    size="xs"
                    testId="export-print-footnotes"
                    options={[
                      { id: 'with', label: 'Со сносками' },
                      { id: 'without', label: 'Без сносок' },
                    ]}
                  />
                </div>
              </div>
            )}

            {/* Выбор книг и режим упаковки */}
            {selected.has('book') && (
              <div className="space-y-3 rounded-2xl border border-zinc-200/80 p-3.5 dark:border-zinc-800">
                {bookList.length === 0 ? (
                  <p className="text-2xs text-muted-foreground dark:text-muted-foreground">
                    Книг пока нет — сначала создайте книгу в разделе «Книги».
                  </p>
                ) : (
                  <>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                        Какие книги выгрузить
                      </span>
                      <SegmentedControl
                        value={packMode}
                        onChange={setPackMode}
                        ariaLabel="Режим упаковки"
                        size="sm"
                        options={PACK_MODES.map(mode => ({ id: mode.id, label: mode.label }))}
                      />
                    </div>
                    <BookPicker
                      books={bookList}
                      selectedIds={selectedBookIds}
                      onChange={setSelectedBookIds}
                    />
                  </>
                )}
              </div>
            )}

            {/* Дополнительные данные (настройки/тема/журнал) */}
            {(selected.has('book') || selected.has('workspace')) && (
              <div className="space-y-2.5 rounded-2xl border border-zinc-200/80 p-3.5 dark:border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                    Дополнительные данные
                  </span>
                  {!extrasEnabled && (
                    <span className="text-2xs text-muted-foreground">
                      Доступно только при упаковке в один файл
                    </span>
                  )}
                </div>
                <div className={cn('space-y-2.5', !extrasEnabled && 'opacity-50')}>
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <Switch
                      checked={extras.settings}
                      disabled={!extrasEnabled}
                      onCheckedChange={value => setExtras(prev => ({ ...prev, settings: value }))}
                      className="mt-0.5"
                    />
                    <span className="min-w-0">
                      <span className="block text-xs text-zinc-700 dark:text-zinc-200">
                        Настройки (без ключей API)
                      </span>
                      <span className="block text-2xs text-muted-foreground">
                        режим подключения, флаги, глубина контекста, модели провайдеров
                      </span>
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <Switch
                      checked={extras.preferences}
                      disabled={!extrasEnabled}
                      onCheckedChange={value =>
                        setExtras(prev => ({ ...prev, preferences: value }))
                      }
                      className="mt-0.5"
                    />
                    <span className="min-w-0">
                      <span className="block text-xs text-zinc-700 dark:text-zinc-200">
                        Тема и локальные предпочтения
                      </span>
                      <span className="block text-2xs text-muted-foreground">
                        тема оформления, избранный внешний чат, флаг онбординга
                      </span>
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <Switch
                      checked={extras.journal}
                      disabled={!extrasEnabled}
                      onCheckedChange={value => setExtras(prev => ({ ...prev, journal: value }))}
                      className="mt-0.5"
                    />
                    <span className="min-w-0">
                      <span className="block text-xs text-zinc-700 dark:text-zinc-200">
                        Журнал вызовов API
                      </span>
                      <span className="block text-2xs text-muted-foreground">
                        последние 30 записей с телами запросов и ответов
                      </span>
                    </span>
                  </label>
                </div>
              </div>
            )}

            {/* Предпросмотр: свёрнут по умолчанию, раскрывается по кнопке. */}
            {previewAvailable && !previewIsBinary ? (
              <div className="space-y-1.5" data-testid="export-preview">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200/80 px-3 py-2 dark:border-zinc-800">
                  <span className="min-w-0 truncate text-xs text-muted-foreground">
                    Предпросмотр
                    {previewArtifact?.content
                      ? ` · ${previewArtifact.filename} · ${symbolsLabel(previewArtifact.content.length)}`
                      : ''}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPreviewOpen(value => !value)}
                    aria-expanded={previewOpen}
                    data-testid="export-preview-toggle"
                    className="h-7 shrink-0 rounded-lg text-2xs"
                  >
                    {previewOpen ? 'Скрыть' : 'Показать'}
                  </Button>
                </div>
                {previewOpen && previewArtifact?.content && (
                  <div data-testid="export-preview-body" className="space-y-1.5">
                    <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-zinc-200 bg-zinc-50 p-3.5 font-mono text-2xs leading-relaxed text-zinc-700 scrollbar-soft dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300">
                      {previewArtifact.content.slice(0, 3000)}
                      {previewArtifact.content.length > 3000 &&
                        '\n\n... (текст обрезан для предпросмотра)'}
                    </div>
                    <div className="flex justify-end">
                      <CopyButton text={previewArtifact.content} label="Скопировать в буфер" />
                    </div>
                  </div>
                )}
              </div>
            ) : previewIsBinary ? (
              <p className="rounded-2xl bg-zinc-50 px-3.5 py-3 text-2xs text-muted-foreground dark:bg-zinc-900/60">
                EPUB — бинарный архив, предпросмотр не показывается. Файл соберётся при скачивании.
              </p>
            ) : previewNote() ? (
              <p className="rounded-2xl bg-zinc-50 px-3.5 py-3 text-2xs text-muted-foreground dark:bg-zinc-900/60">
                {previewNote()}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Чужой текст — это не бэкап: у него нет конверта и глав, поэтому
                путь другой — отдельный мастер разбора и анализа. */}
            <div className="rounded-2xl border border-primary/25 bg-primary/5 p-3.5 dark:border-primary/30 dark:bg-primary/10">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <BookOpen className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                    Сторонняя книга: MD, TXT, HTML, FB2, EPUB, DOCX, DOC, ODT, PDF
                  </p>
                  <p className="mt-1 text-2xs leading-snug text-zinc-600 dark:text-zinc-300">
                    Текст, который написан не здесь: мастер разделит его на главы, соберёт
                    Библию мира и создаст новую книгу. Резервные копии ниже — про другое.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    data-testid="transfer-foreign-book"
                    onClick={() => {
                      onOpenChange(false);
                      emitAppCommand({ type: 'open-book-import' });
                    }}
                    className="mt-2 gap-1.5 rounded-xl border-primary/30 text-2xs text-primary hover:bg-primary/10"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    Загрузить стороннюю книгу
                  </Button>
                </div>
              </div>
            </div>

            {/* Зона загрузки файла */}
            <ImportDropZone
              dragging={dragging}
              onDraggingChange={setDragging}
              onFile={handleFile}
              inputRef={fileInputRef}
            />

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span>…или вставьте JSON</span>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => prepareImport(importText)}
                    disabled={!importText.trim()}
                    className="h-7 rounded-lg text-2xs"
                  >
                    Проверить
                  </Button>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Очистить"
                          onClick={clearImport}
                          disabled={!importText && !detection}
                          className="h-7 w-7 rounded-lg"
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="text-xs">
                      Очистить
                    </TooltipContent>
                  </Tooltip>
                </div>
              </div>
              <Textarea
                value={importText}
                onChange={e => setImportText(e.target.value)}
                onBlur={() => importText.trim() && prepareImport(importText)}
                rows={6}
                placeholder='{"id": "...", "title": "...", "chapters": [...]}'
                className="rounded-2xl font-mono text-2xs leading-relaxed"
              />
            </div>

            {/* Сводка и подтверждение */}
            {detection && !detection.error && (
              <div className="flex flex-col gap-2 rounded-2xl border border-primary/25 bg-primary/10 p-3 dark:border-primary/30 dark:bg-primary/15 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2 text-xs text-primary dark:text-primary">
                  <Badge className="shrink-0 rounded-lg bg-primary text-2xs text-primary-foreground">
                    {IMPORT_KIND_LABELS[detection.kind]}
                  </Badge>
                  <span className="leading-snug">{detection.summary}</span>
                </div>
                <span className="shrink-0 text-2xs text-primary dark:text-primary">
                  Проверьте и нажмите «Применить импорт»
                </span>
              </div>
            )}

            {/* Шаг «что нашли в файле»: совпадения с библиотекой и стратегия.
                Нет совпадений — блока нет, поведение прежнее. */}
            {detection?.kind === 'books' && !detection.error && collisions.length > 0 && (
              <BooksImportCollisions
                collisions={collisions}
                strategy={collisionStrategy}
                onChange={setCollisionStrategy}
              />
            )}

            {status && (
              <div className="flex items-start gap-2 rounded-2xl border border-success/25 bg-success/10 p-3 text-xs text-success dark:border-success/30 dark:bg-success/15 dark:text-success">
                <Check className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="leading-snug">{status}</span>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-2xl border border-danger/25 bg-danger/10 p-3 text-xs text-danger dark:border-danger/30 dark:bg-danger/15 dark:text-danger">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="leading-snug">{error}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </ModalShell>
  );
};
