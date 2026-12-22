import React, { useEffect, useId, useState, useRef } from 'react';
import { Chapter } from '../../types/book';
import { useBookStore } from '../../stores/useBookStore';
import { useEditorStatusStore } from '../../stores/useEditorStatusStore';
import {
  registerContentFlusher,
  registerEmergencyDraftFlusher,
} from '../../utils/pendingEdits';
import { clearEditorDraft, readEditorDraft, saveEditorDraft } from '../../utils/editorDrafts';
import { countVolume, formatCounterValue } from '../../utils/volumeCounters';
import { useVolumePrefsStore } from '../../stores/useVolumePrefsStore';
import { dailyProgress } from '../../utils/dailyProgress';
import { ChapterMetaRow } from './ChapterMetaRow';
import { ChapterTitleField } from './ChapterTitleField';
import { MarkupTextEditor, type MarkupEditorApi } from './MarkupTextEditor';
import { RichTextEditor, type RichEditorApi } from './rich/RichTextEditor';
import { ScrollIndicator } from './ScrollIndicator';
import { EditorTopToolbar, type EditorToolbarActions } from './FormatRail';
import { ChapterLeading } from './ChapterLeading';
import { useEditorPrefs } from '../../hooks/useEditorPrefs';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useUiDensity } from '../../hooks/useUiDensity';
import { isMetaRowVisible } from '../../utils/uiPrefs';
import type { EditorMarkId } from '../../utils/editorMarkup';
import { subscribeAppCommands } from '../../utils/commandBus';
import {
  isAssistantBook,
  resolveRunStages,
  stageRequiresContent,
} from '../../utils/pipelineResolve';
import { isStageDone } from '../../utils/stageStatus';
import { useChapterIllustrationInsert } from '../../hooks/useChapterIllustrationInsert';
import { AssistEmptyState } from './AssistEmptyState';
import { ChapterVersionsDialog } from './ChapterVersionsDialog';
import { ChapterEpigraphDialog } from './ChapterEpigraphField';
import { EditorSearchBar } from './EditorSearchBar';
import { useEditorSearch } from './useEditorSearch';
import { EDITOR_COLUMN_MAX, EDITOR_WIDE_MEDIA_QUERY } from './workspaceChrome';
import { cn } from '@/lib/utils';
import { EditorContextMenu } from './EditorContextMenu';
import { showError, showSuccess } from '../../utils/toast';
import { hasFootnotes, parseFootnotes } from '../../utils/footnotes';
import { NotesPanel } from './NotesPanel';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';
import { NOTES } from '../icons/semantics';
import { anchorReviewComment } from '../../utils/reviewComments';
import { newStyleMark, newStyleNote } from '../../stores/chapterStyleFeedback';
import type { StyleVerdict } from '../../types/styleFeedback';
import type { ReviewComment } from '../../types/reviewComment';
import { contentRevision, type TextSelection } from '../../utils/chapterScenes';

interface ChapterEditorProps {
  chapter: Chapter;
  /** Режим фокусировки: только содержание, без лишних деталей. */
  zenMode?: boolean;
  /** Куда редактор отдаёт действия верхней панели форматирования. */
  editorActionsRef?: React.MutableRefObject<EditorToolbarActions | null>;
  /** Инструменты правки уже встроены в верхнюю строку рабочей зоны. */
  toolbarInBar?: boolean;
  /** В режиме сравнения двух глав панель заметок скрыта в обеих колонках. */
  hideNotesPanel?: boolean;
  /** Сообщить родителю узел прокрутки — для синхронной прокрутки двух глав. */
  onScrollHost?: (element: HTMLElement | null) => void;
}

/**
 * Статус «Сохранено» для главы. Живёт на уровне модуля: запись в стор
 * императивная, и эффект-флашер не должен зависеть от замыкания компонента.
 */
function markSaved(chapterId: string): void {
  useEditorStatusStore.getState().setSaveStatus(chapterId, 'saved');
}

/**
 * Простой, после которого сессия правки считается законченной: следующая
 * правка снимет новый срез истории.
 */
const EDIT_SESSION_IDLE_MS = 2 * 60 * 1000;

/**
 * Дебаунс черновика-щита (`utils/editorDrafts`). Короче записи в книгу
 * (600 мс): если приложение умрёт в окне между ними, последние символы уже
 * лежат в черновике, а не потеряны.
 */
const EDITOR_DRAFT_DEBOUNCE_MS = 500;

/**
 * Редактор главы: название по центру колонки и текст.
 *
 * Своей строки-заголовка здесь больше нет: номер главы и статус сохранения
 * показывает `ChapterIndicator` в строке действий, пайплайн — чипсы в её
 * середине, а «История версий» и «Сохранить сейчас» приходят командами шины из
 * меню «…». Текст и debounce остаются здесь — единственном месте, которое знает,
 * что именно ещё не записано. Журнал версий и откат — в `ChapterVersionsDialog`.
 */
export const ChapterEditor: React.FC<ChapterEditorProps> = ({
  chapter,
  editorActionsRef,
  toolbarInBar = false,
  hideNotesPanel = false,
  onScrollHost,
}) => {
  const editorInstanceKey = useId();
  const [content, setContent] = useState(chapter.content || '');
  // Журнал версий и откат живут в `ChapterVersionsDialog`: здесь только «открыт
  // ли он» — состояние приходит командой шины из меню «…».
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const { showAi } = useInterfaceMode();
  const [notesOpen, setNotesOpen] = useState(false);
  const [notesFocusId, setNotesFocusId] = useState<string | null>(null);
  const currentBook = useBookStore(state => state.currentBook);
  const bookId = currentBook?.id ?? null;
  const noteCount =
    (chapter.reviewComments?.length ?? 0) +
    (hasFootnotes(content) ? parseFootnotes(content).footnotes.length : 0);

  const contentTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Черновик-щит: таймер записи и адрес (книга+глава) на момент правки. Адрес
  // держим ref'ом: на размонтировании старой главы он ещё указывает на неё.
  const draftTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftKeyRef = useRef<{ bookId: string; chapterId: string } | null>(null);
  // Актуальные значения для флашера и команд шины (не зависят от перерисовки).
  const contentRef = useRef(content);
  const chapterIdRef = useRef(chapter.id);
  const chapterRef = useRef(chapter);
  chapterRef.current = chapter;
  const forceSaveRef = useRef<() => void>(() => {});
  // Сессия правки: текст на входе в сессию и признак «срез уже снят». Одна
  // сессия = один срез истории, иначе каждая пауза в наборе вытесняла бы журнал.
  const sessionBaselineRef = useRef(chapter.content || '');
  const sessionSnapshotTakenRef = useRef(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Режим показа и свёрнутость рейла `#` — настройки устройства (Настройки →
  // Интерфейс). Формат хранения текста от них не зависит.
  const editorPrefs = useEditorPrefs();
  // Телефон: панель форматирования пристыкована к низу и не занимает ширину.
  const { isCompact } = useUiDensity();
  // На широком экране заметки по умолчанию живут справа от текста, на узком —
  // под ним. Ширину считаем по контейнеру редактора, а не только по viewport:
  // при открытой левой панели и чате правая колонка заметок не должна съедать
  // текст до нечитаемой полосы.
  const rowRef = useRef<HTMLDivElement | null>(null);
  const [rowWidth, setRowWidth] = useState(0);
  useEffect(() => {
    const element = rowRef.current;
    if (!element) return;
    const measure = () => setRowWidth(element.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const wideEditor =
    useMediaQuery(EDITOR_WIDE_MEDIA_QUERY) && (rowWidth === 0 || rowWidth >= 960);
  const richApi = useRef<RichEditorApi | null>(null);
  const markupApi = useRef<MarkupEditorApi | null>(null);
  // Режим нужен обработчику команды шины, подписанному один раз: ref не устаревает.
  const editorModeRef = useRef(editorPrefs.mode);
  editorModeRef.current = editorPrefs.mode;
  // Узел прокрутки текста (поле того режима, который сейчас показан): на него
  // подписан внешний `ScrollIndicator` и синхронная прокрутка двух глав.
  const [scrollHost, setScrollHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    onScrollHost?.(scrollHost);
    return () => {
      if (scrollHost) onScrollHost?.(null);
    };
  }, [scrollHost, onScrollHost]);

  const applyMark = (mark: EditorMarkId) => {
    if (editorPrefs.mode === 'rich') richApi.current?.applyMark(mark);
    else markupApi.current?.applyMark(mark);
  };

  useEffect(() => {
    contentRef.current = content;
  }, [content]);

  useEffect(() => {
    chapterIdRef.current = chapter.id;
    draftKeyRef.current = bookId ? { bookId, chapterId: chapter.id } : null;
    // Новая глава в редакторе: статус начинается с «Сохранено».
    useEditorStatusStore.getState().reset(chapter.id);
    const currentChapter = chapterRef.current;
    setNotesOpen(
      hasFootnotes(currentChapter.content || '') ||
        (currentChapter.reviewComments?.length ?? 0) > 0
    );
    // Начальное состояние панели — только при смене главы: правка текста не
    // должна принудительно открывать/закрывать панель.
  }, [chapter.id, bookId]);

  const previousNoteCountRef = useRef(noteCount);
  useEffect(() => {
    const previous = previousNoteCountRef.current;
    previousNoteCountRef.current = noteCount;
    // Первая сноска/заметка сама открывает панель, удаление последней —
    // закрывает: пустая панель не занимает место у текста.
    if (noteCount > 0 && previous === 0) setNotesOpen(true);
    if (noteCount === 0 && previous > 0) setNotesOpen(false);
  }, [noteCount]);

  // Новая глава открывается с начала, а не на позиции предыдущей: узел прокрутки
  // один на все главы, поэтому его позицию сбрасываем явно при смене `chapter.id`.
  useEffect(() => {
    if (!scrollHost) return;
    scrollHost.scrollTop = 0;
    scrollHost.scrollLeft = 0;
  }, [chapter.id, scrollHost]);

  /** Начинает новую сессию правки: первый срез будет снят со следующей записи. */
  const startEditSession = (baseline: string) => {
    sessionBaselineRef.current = baseline;
    sessionSnapshotTakenRef.current = false;
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  };

  /**
   * Снять черновик-щит главы: текст уже в книге. Отменяет и ещё не сработавшую
   * запись черновика — иначе таймер воскресил бы черновик после очистки.
   */
  const clearDraftFor = (chapterId: string, value?: string) => {
    const draft = draftKeyRef.current;
    if (!draft || draft.chapterId !== chapterId) return;
    // Снимаем щит только когда черновик действительно доехал до книги. Иначе
    // no-op persist (уход из главы, flush без правок) стирал бы аварийный хвост.
    if (value !== undefined) {
      const saved = readEditorDraft(draft.bookId, draft.chapterId);
      if (saved && saved.text !== value) return;
    }
    if (draftTimeoutRef.current) {
      clearTimeout(draftTimeoutRef.current);
      draftTimeoutRef.current = null;
    }
    clearEditorDraft(draft.bookId, draft.chapterId);
  };

  /**
   * Запись текста в книгу. **Первое** сохранение сессии идёт со срезом
   * «Ручная правка — до изменений», дальше — без срезов: одна сессия правки =
   * один срез, поэтому журнал не вытесняется набором текста по буквам.
   *
   * Успешная запись снимает черновик-щит; если писать некуда (книга сменилась
   * или удалена), черновик остаётся до TTL — лучше мусор, чем потерянный текст.
   */
  const persistContent = (chapterId: string, value: string) => {
    const state = useBookStore.getState();
    const target = state.currentBook?.chapters.find(c => c.id === chapterId);
    if (!target) return;
    if (target.content === value) {
      markSaved(chapterId);
      clearDraftFor(chapterId, value);
      return;
    }
    // Срез снимается, когда есть что восстанавливать: глава уже содержала текст
    // и правка сдвинула его от начала сессии. Пустая глава и флаш после отката
    // (текст совпадает с началом сессии) срез не тратят.
    const hasPriorText = target.content.trim().length > 0;
    const firstOfSession =
      !sessionSnapshotTakenRef.current && hasPriorText && sessionBaselineRef.current !== value;
    state.updateChapterContent(
      chapterId,
      value,
      firstOfSession,
      firstOfSession ? 'Ручная правка — до изменений' : undefined,
      undefined,
      undefined,
      undefined,
      firstOfSession ? 'manual' : undefined
    );
    if (firstOfSession) sessionSnapshotTakenRef.current = true;
    markSaved(chapterId);
    clearDraftFor(chapterId, value);
  };

  // Свежие версии для эффектов, зарегистрированных один раз.
  const persistRef = useRef(persistContent);
  persistRef.current = persistContent;
  const startSessionRef = useRef(startEditSession);
  startSessionRef.current = startEditSession;

  // Синхронизация текста при смене главы / генерации / откате версии.
  // Внешняя запись (агент, откат, другая вкладка) начинает новую сессию правки:
  // срез снимается заново, а своя правка не откатывается молча.
  useEffect(() => {
    const next = chapter.content || '';
    if (next === contentRef.current) {
      setContent(next);
      return;
    }
    // Внешняя запись (агент, откат, другая вкладка) новее нашего debounce.
    // Снимаем таймер: иначе он через 600 мс записал бы старый текст поверх
    // нового. Своя правка уже ушла в книгу перед прогоном (`flushPendingContent`).
    if (contentTimeoutRef.current) {
      clearTimeout(contentTimeoutRef.current);
      contentTimeoutRef.current = null;
    }
    // Несохранённый черновик этой правки тоже устарел: внешняя запись новее.
    if (draftTimeoutRef.current) {
      clearTimeout(draftTimeoutRef.current);
      draftTimeoutRef.current = null;
    }
    startSessionRef.current(next);
    setContent(next);
  }, [chapter.id, chapter.content]);

  useEffect(() => {
    return () => {
      if (contentTimeoutRef.current) {
        clearTimeout(contentTimeoutRef.current);
        contentTimeoutRef.current = null;
      }
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      // Уход из главы: недописанное сохраняем вместе со срезом сессии — иначе
      // откат теряет последнюю правку. `chapterIdRef` ещё указывает на старую
      // главу: React выполняет очистки до эффектов нового рендера.
      persistRef.current(chapterIdRef.current, contentRef.current);
    };
  }, [chapter.id]);

  // Регистрируем флашер отложенного сохранения: перед агентами WritingWorkspace
  // вызывает его, чтобы проверки шли по свежему тексту, а не по debounce-паузе.
  useEffect(() => {
    registerContentFlusher(() => {
      if (contentTimeoutRef.current) {
        clearTimeout(contentTimeoutRef.current);
        contentTimeoutRef.current = null;
      }
      persistRef.current(chapterIdRef.current, contentRef.current);
      // Флаш перед агентом закрывает сессию: следующий заход в текст начнёт новую.
      startSessionRef.current(contentRef.current);
    }, editorInstanceKey);
    // Аварийный черновик пишется синхронно на pagehide/уходе в фон — после
    // основного флашера. Даже если сброс в IndexedDB не успеет подтвердиться,
    // хвост набора останется в черновике и banner предложит его вернуть.
    registerEmergencyDraftFlusher(() => {
      const bookId = useBookStore.getState().currentBook?.id;
      const chapterId = chapterIdRef.current;
      const value = contentRef.current;
      if (bookId && value.trim()) saveEditorDraft(bookId, chapterId, value);
    }, editorInstanceKey);
    return () => {
      registerContentFlusher(null, editorInstanceKey);
      registerEmergencyDraftFlusher(null, editorInstanceKey);
    };
  }, [editorInstanceKey]);

  /**
   * Действия главы приходят из меню «…» командами шины: диалог истории и
   * принудительное сохранение живут здесь, где есть текст и таймер debounce.
   */
  useEffect(
    () =>
      subscribeAppCommands(command => {
        if (command.type === 'open-chapter-history') setIsHistoryOpen(true);
        else if (command.type === 'save-chapter-now') forceSaveRef.current();
        // Цитата из карточки метки: подсветить и прокрутить её в тексте главы.
        else if (command.type === 'focus-style-quote') {
          if (editorModeRef.current === 'rich') richApi.current?.focusQuote(command.quote);
          else markupApi.current?.focusQuote(command.quote);
        }
        // Иллюстрация из карточки правой панели: подсветить её в тексте.
        else if (command.type === 'focus-illustration') {
          if (editorModeRef.current === 'rich') richApi.current?.focusImage(command.assetId);
          else markupApi.current?.focusImage(command.assetId);
        }
      }),
    []
  );

  /** Простой 2 минуты закрывает сессию: следующая правка начнёт новую. */
  const touchIdleTimer = () => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => {
      const state = useBookStore.getState();
      const target = state.currentBook?.chapters.find(c => c.id === chapterIdRef.current);
      startSessionRef.current(target?.content ?? contentRef.current);
    }, EDIT_SESSION_IDLE_MS);
  };

  const handleContentChange = (val: string) => {
    contentRef.current = val;
    setContent(val);
    useEditorStatusStore.getState().setSaveStatus(chapter.id, 'saving');

    // Черновик-щит пишется раньше записи в книгу. Адрес фиксируем сейчас: к
    // срабатыванию таймера открытой может быть уже другая глава.
    const draft = draftKeyRef.current;
    if (draft) {
      if (draftTimeoutRef.current) clearTimeout(draftTimeoutRef.current);
      draftTimeoutRef.current = setTimeout(() => {
        draftTimeoutRef.current = null;
        // Запись в книгу могла успеть раньше (флаш, принудительное сохранение):
        // тогда черновик не нужен и не воскресает после очистки.
        const saved = useBookStore
          .getState()
          .currentBook?.chapters.find(c => c.id === draft.chapterId)?.content;
        if (saved === val) return;
        // Пока висит нерешённый аварийный черновик, новый ввод не затирает его:
        // иначе автор терял бы шанс восстановить хвост, просто начав печатать.
        const pending = readEditorDraft(draft.bookId, draft.chapterId);
        if (pending && saved !== undefined && pending.text !== saved) return;
        saveEditorDraft(draft.bookId, draft.chapterId, val);
      }, EDITOR_DRAFT_DEBOUNCE_MS);
    }

    if (contentTimeoutRef.current) clearTimeout(contentTimeoutRef.current);
    contentTimeoutRef.current = setTimeout(() => {
      persistRef.current(chapter.id, val);
      markSaved(chapter.id);
    }, 600);
    touchIdleTimer();
  };

  const handleForceSave = () => {
    if (contentTimeoutRef.current) {
      clearTimeout(contentTimeoutRef.current);
      contentTimeoutRef.current = null;
    }
    persistContent(chapterIdRef.current, contentRef.current);
  };
  forceSaveRef.current = handleForceSave;

  /**
   * Поиск и замена по главе. Состояние, запись замен, `Cmd/Ctrl+F` и подсветка
   * живут в `useEditorSearch`; панель — `EditorSearchBar`. Здесь остаются вызов
   * хука и монтирование панели — `ChapterEditor` держится под бюджетом файла.
   */
  const focusEditorText = () => {
    if (editorModeRef.current === 'rich') richApi.current?.focus();
    else markupApi.current?.focus();
  };
  const search = useEditorSearch({
    content,
    onContentChange: handleContentChange,
    focusEditor: focusEditorText,
    mode: editorPrefs.mode,
    richApi,
  });

  // Быстрый старт и новая пустая глава: курсор сразу в тексте, чтобы можно было
  // печатать без лишнего клика. На телефоне не поднимаем клавиатуру сами.
  const autoFocusedChapterRef = useRef<string | null>(null);
  useEffect(() => {
    if (!chapter.id || chapter.content.trim() || isCompact) return;
    if (autoFocusedChapterRef.current === chapter.id) return;
    autoFocusedChapterRef.current = chapter.id;
    const timer = window.setTimeout(() => focusEditorText(), 0);
    return () => window.clearTimeout(timer);
    // focusEditorText читает только рефы редакторов и стабилен по смыслу.
  }, [chapter.id, chapter.content, isCompact]);

  const volume = countVolume(content);
  const primaryFormat = useVolumePrefsStore(state => state.formats[0] ?? 'authorSheets');
  const todayDelta = currentBook ? dailyProgress(currentBook).delta : 0;
  const todayText = `${todayDelta < 0 ? '−' : '+'}${formatCounterValue(
    { chars: Math.abs(todayDelta), words: Math.round(Math.abs(todayDelta) / 6.2) },
    primaryFormat
  )}`;
  const showMetaRow = isMetaRowVisible(editorPrefs, isCompact);

  /**
   * Контур «Я пишу сам»: подсказка вместо «используйте агента „Написать текст“».
   * Кнопка запускает первый незакрытый этап-помощник — тот же `run-agent`, что и
   * у чипсов, поэтому второго пути запуска не появляется.
   */
  const assistantMode = showAi && isAssistantBook(currentBook);
  // Подсказка с кнопкой имеет смысл только для помощника, который умеет
  // работать с пустой главой (например, «План»). «Мир» без текста запускать
  // нельзя, поэтому пустой главе быстрого старта остаётся только placeholder.
  const nextAssistantStage = assistantMode && currentBook
    ? resolveRunStages(currentBook).find(
        stage =>
          !isStageDone(stage, currentBook, chapter) &&
          (!stageRequiresContent(stage.kind) || content.trim() !== '')
      )
    : undefined;

  const editorPlaceholder = assistantMode
    ? 'Напишите главу — помощники проверят её, когда текст появится…'
    : 'Начните писать текст главы…';

  // Иллюстрации главы: файл → вложение в `assets` → маркер в тексте. Хук знает
  // только про файл и store; какой редактор получит маркер, решает этот колбэк.
  const { illustrations, resolveImage, pickImage, handleImageFile, imageError, imageInputRef } =
    useChapterIllustrationInsert({
      bookId: currentBook?.id ?? null,
      insert: (assetId, caption) => {
        if (editorPrefs.mode === 'rich') richApi.current?.insertImage(assetId, caption);
        else markupApi.current?.insertImage(assetId, caption);
      },
    });

  /**
   * Эпиграф правится только диалогом из рейла: в рабочей области нет ни кнопки
   * «Добавить эпиграф», ни формы над текстом — обе двигали абзацы.
   */
  const [epigraphOpen, setEpigraphOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    selectedText: string;
    selection: TextSelection | null;
  } | null>(null);
  const openEpigraphDialog = () => setEpigraphOpen(true);

  useEffect(() => {
    setContextMenu(null);
  }, [chapter.id]);

  const openContextMenu = (event: React.MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (!target?.closest('textarea, [contenteditable="true"]')) return;
    event.preventDefault();
    const rawSelection =
      (editorPrefs.mode === 'rich'
        ? richApi.current?.getSelection()
        : markupApi.current?.getSelection()) ?? { text: '' };
    const selectedText = rawSelection.text.trim();
    const selection: TextSelection | null = selectedText
      ? { ...rawSelection, text: selectedText, revision: contentRevision(contentRef.current) }
      : null;
    setContextMenu({ x: event.clientX, y: event.clientY, selectedText, selection });
  };

  const closeContextMenu = () => setContextMenu(null);

  const runContextAction = (action: () => void) => {
    action();
    closeContextMenu();
  };

  /** Верх полотна: телефон — название внутри текста, иначе — закреплён сверху. */
  const leading = (
    <ChapterLeading chapter={chapter} compact={isCompact} onEditEpigraph={openEpigraphDialog} />
  );

  const currentSelectionText = () =>
    editorPrefs.mode === 'rich'
      ? richApi.current?.getSelectionText() ?? ''
      : markupApi.current?.getSelectionText() ?? '';

  const addNoteFromSelection = (quote?: string) => {
    const selected = (quote ?? currentSelectionText()).trim();
    const created = anchorReviewComment(chapter.content || '', {
      quote: selected,
      text: '',
      severity: 'P2',
      source: 'author',
    });
    const note: ReviewComment = {
      ...created,
      // Общая мысль автора без якоря — нормальная заметка, не «осиротевшая».
      orphaned: selected ? created.orphaned : false,
    };
    useBookStore.getState().addReviewComment(chapter.id, note);
    setNotesFocusId(note.id);
    setNotesOpen(true);
  };

  /** Метка стиля для ИИ: пишется в отдельный слой `styleFeedback`, не в заметки. */
  const recordStyleMark = (verdict: StyleVerdict, quote: string, note: string) => {
    useBookStore.getState().updateChapterStyleFeedback(chapter.id, current => ({
      ...current,
      marks: [...current.marks, newStyleMark(verdict, quote, note)],
    }));
    showSuccess(verdict === 'bad' ? 'Отмечено: так плохо' : 'Отмечено: так хорошо');
  };

  /** Заметка для ИИ: отдельно от авторских заметок, скрыта в упрощённом режиме. */
  const recordStyleNote = (quote: string, text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    useBookStore.getState().updateChapterStyleFeedback(chapter.id, current => ({
      ...current,
      notes: [...current.notes, newStyleNote(trimmed, quote || undefined)],
    }));
    showSuccess('Заметка для ИИ добавлена');
  };

  const selectAllInEditor = () => {
    if (editorPrefs.mode === 'rich') richApi.current?.selectAll();
    else markupApi.current?.selectAll();
  };

  const topToolbarActions: EditorToolbarActions = {
    onFormat: applyMark,
    onInsertImage: pickImage,
    onEpigraph: openEpigraphDialog,
    onAddNote: () => addNoteFromSelection(),
  };
  if (editorActionsRef) editorActionsRef.current = topToolbarActions;
  useEffect(
    () => () => {
      if (editorActionsRef) editorActionsRef.current = null;
    },
    [editorActionsRef]
  );

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Название главы и текст: одна адаптивная колонка по центру. Верхняя
          панель форматирования и вставок — над названием, как в офисных
          приложениях; скроллится только текст. */}
      <div
        ref={rowRef}
        data-testid="chapter-editor-row"
        className="flex min-h-0 min-w-0 flex-1 overflow-hidden"
      >
        <div
          data-testid="chapter-editor-column"
          className={cn('flex h-full min-h-0 flex-col', EDITOR_COLUMN_MAX)}
        >
          {!toolbarInBar && <EditorTopToolbar {...topToolbarActions} variant="panel" />}
          <div className="relative flex min-h-0 flex-1 flex-col px-4 pb-2 pt-1.5 sm:px-8 sm:pt-2">
            {/* Телефон: название живёт внутри скроллящегося полотна (см.
                `leading` ниже) — уезжает вверх, когда автор листает главу.
                Планшет и компьютер: прежнее поведение — название закреплено над
                текстом в нескролливающейся зоне. */}
            {!isCompact && <ChapterTitleField chapter={chapter} />}
            {!isCompact && (
              <div
                aria-hidden
                className="mb-2.5 mt-0.5 h-px w-full shrink-0 bg-zinc-200/80 dark:bg-zinc-800/80"
              />
            )}

            {/* Панель поиска стоит в потоке: она не перекрывает абзацы.
                Эпиграф переехал внутрь полотна текста (`canvasLeading`) —
                фиксированной зоны над рамкой больше нет. */}
            {search.isOpen && <EditorSearchBar controller={search} className="mb-2" />}

            {/* Текст в рамке, которой нет в покое: рукопись читается как страница,
                а не как форма. Граница проявляется при наведении и фокусе внутри —
                тот же тон `zinc-200/60`. Рамка одна: второй
                контур (12px внутри) убран, поэтому нет двух концентрических углов.
                Полоса прокрутки вынесена из рамки — `ScrollIndicator` в отступе
                панели. `-mx-3 px-3` гасит отступ: первая строка остаётся
                выровненной по названию главы, а не съезжает. */}
            <div
              data-testid="chapter-text-frame"
              onContextMenu={openContextMenu}
              className={cn(
                'relative -mx-3 flex min-h-0 flex-1 flex-col rounded-2xl border border-transparent px-3 py-1.5 transition-colors hover:border-zinc-200/60 focus-within:border-zinc-200/60 dark:hover:border-zinc-800/60 dark:focus-within:border-zinc-800/60',
                'pb-1.5'
              )}
            >
              {editorPrefs.mode === 'rich' ? (
                <RichTextEditor
                  value={content}
                  onChange={handleContentChange}
                  apiRef={richApi}
                  scrollRef={setScrollHost}
                  grow={isCompact}
                  textAlign={editorPrefs.textAlign}
                  leading={leading}
                  placeholder={editorPlaceholder}
                  resolveImage={resolveImage}
                  assetsVersion={illustrations.length}
                />
              ) : (
                <MarkupTextEditor
                  value={content}
                  onChange={handleContentChange}
                  apiRef={markupApi}
                  scrollRef={setScrollHost}
                  grow={isCompact}
                  textAlign={editorPrefs.textAlign}
                  // Эпиграф одинаков в обоих режимах: он часть полотна текста,
                  // а не украшение одного редактора.
                  leading={leading}
                  placeholder={editorPlaceholder}
                  searchMatches={search.isOpen ? search.matches : undefined}
                  searchActive={search.active}
                />
              )}
              {/* Скрытое поле выбора файла: кнопка «Иллюстрация» на панели
                  открывает его, а запись идёт в ленивый store вложений. */}
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                data-testid="illustration-file-input"
                className="hidden"
                onChange={handleImageFile}
              />
              {imageError && (
                <div
                  role="alert"
                  data-testid="illustration-error"
                  className="absolute inset-x-3 bottom-3 z-30 rounded-xl border border-warning/40 bg-white/95 px-3 py-2 text-2xs leading-relaxed text-warning shadow-lg backdrop-blur dark:bg-zinc-900/95"
                >
                  {imageError}
                </div>
              )}
              {/* Пустая глава в контуре помощников: объясняем, кому она нужна, и
                  даём один вход — запуск первого незакрытого помощника. */}
              {assistantMode && content.trim() === '' && nextAssistantStage && (
                <AssistEmptyState agentId={nextAssistantStage.agentId} />
              )}
              {contextMenu && (
                <EditorContextMenu
                  x={contextMenu.x}
                  y={contextMenu.y}
                  selectedText={contextMenu.selectedText}
                  onClose={closeContextMenu}
                  onFormat={mark =>
                    runContextAction(() => {
                      handleForceSave();
                      applyMark(mark);
                    })
                  }
                  onStartScene={() =>
                    runContextAction(() => {
                      handleForceSave();
                      const ok = useBookStore
                        .getState()
                        .startSceneBeforeSelection(
                          chapter.id,
                          contextMenu.selection ?? contextMenu.selectedText
                        );
                      if (ok) showSuccess('Начата новая сцена');
                      else showError('Не удалось найти выделенный текст в главе');
                    })
                  }
                  onSplitChapter={() =>
                    runContextAction(() => {
                      handleForceSave();
                      const created = useBookStore
                        .getState()
                        .splitChapterAtSelection(
                          chapter.id,
                          contextMenu.selection ?? contextMenu.selectedText
                        );
                      if (created) showSuccess('Начата новая глава');
                      else showError('Не удалось найти выделенный текст в главе');
                    })
                  }
                  onNewChapter={() =>
                    runContextAction(() => {
                      handleForceSave();
                      useBookStore.getState().addChapter();
                    })
                  }
                  onAddNote={quote => {
                    runContextAction(() => {
                      handleForceSave();
                      addNoteFromSelection(quote);
                    });
                  }}
                  showAi={showAi}
                  onMarkStyle={(verdict, note) => {
                    runContextAction(() => {
                      handleForceSave();
                      recordStyleMark(verdict, contextMenu.selectedText, note);
                    });
                  }}
                  onAddAiNote={note => {
                    runContextAction(() => {
                      handleForceSave();
                      recordStyleNote(contextMenu.selectedText, note);
                    });
                  }}
                  onInsertImage={() => runContextAction(() => pickImage())}
                  onEpigraph={() => runContextAction(() => openEpigraphDialog())}
                  onSelectAll={() => runContextAction(selectAllInEditor)}
                />
              )}
              <ScrollIndicator
                scrollRef={scrollHost}
                className="inset-y-1.5 right-[-8px] w-1.5 sm:right-[-14px]"
              />
            </div>

            {/* Заметки и сноски внизу под текстом: настройка «Внизу» или узкий экран. */}
            {!hideNotesPanel &&
              notesOpen &&
              noteCount > 0 &&
              (editorPrefs.footnotes === 'bottom' || !wideEditor) && (
                <NotesPanel
                chapter={chapter}
                content={content}
                onChangeContent={handleContentChange}
                placement="bottom"
                onClose={() => setNotesOpen(false)}
                getSelectionText={() =>
                  editorPrefs.mode === 'rich'
                    ? richApi.current?.getSelectionText() ?? ''
                    : markupApi.current?.getSelectionText() ?? ''
                }
                focusCommentId={notesFocusId}
              />
            )}
          </div>
        </div>

        {/* Заметки и сноски справа от текста — отдельная колонка вне рамки
            редактора: текст не сжимается вместе с полями. */}
        {!hideNotesPanel &&
          wideEditor &&
          editorPrefs.footnotes === 'right' &&
          notesOpen &&
          noteCount > 0 && (
            <NotesPanel
            chapter={chapter}
            content={content}
            onChangeContent={handleContentChange}
            placement="right"
            onClose={() => setNotesOpen(false)}
            getSelectionText={() =>
              editorPrefs.mode === 'rich'
                ? richApi.current?.getSelectionText() ?? ''
                : markupApi.current?.getSelectionText() ?? ''
            }
            focusCommentId={notesFocusId}
          />
        )}
        {!hideNotesPanel &&
          wideEditor &&
          editorPrefs.footnotes === 'right' &&
          !notesOpen &&
          noteCount > 0 && (
            <aside className="flex w-9 shrink-0 justify-center border-l border-zinc-200/80 pt-2 dark:border-zinc-800">
            <button
              type="button"
              data-testid="notes-toggle"
              onClick={() => setNotesOpen(true)}
              aria-label="Открыть заметки"
              title="Заметки"
              className="relative flex h-8 w-8 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-zinc-100 hover:text-foreground dark:hover:bg-zinc-800"
            >
              <NOTES className="h-4 w-4" />
              {noteCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-2xs font-semibold tabular-nums text-primary-foreground">
                  {noteCount > 9 ? '9+' : noteCount}
                </span>
              )}
            </button>
          </aside>
        )}

      </div>

      {/* Футер: счётчики объёма (клик — выбор) и время чтения. */}
      {showMetaRow && <ChapterMetaRow volume={volume} todayText={todayText} />}

      {/* Эпиграф: единственный вход правки — инструмент рейла или пилюли. */}
      <ChapterEpigraphDialog
        chapter={chapter}
        open={epigraphOpen}
        onOpenChange={setEpigraphOpen}
      />

      {/* Версии главы: сравнение по сценам и откат — команда из меню «…» */}
      <ChapterVersionsDialog
        open={isHistoryOpen}
        onOpenChange={setIsHistoryOpen}
        chapter={chapter}
        content={content}
      />
    </div>
  );
};
