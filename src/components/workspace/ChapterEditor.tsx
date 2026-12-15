import React, { useState, useEffect, useRef } from 'react';
import { Chapter } from '../../types/book';
import { useBookStore } from '../../stores/useBookStore';
import { useEditorStatusStore } from '../../stores/useEditorStatusStore';
import {
  registerContentFlusher,
  registerEmergencyDraftFlusher,
} from '../../utils/pendingEdits';
import { clearEditorDraft, readEditorDraft, saveEditorDraft } from '../../utils/editorDrafts';
import { countVolume } from '../../utils/volumeCounters';
import { ChapterMetaRow } from './ChapterMetaRow';
import { ChapterTitleField } from './ChapterTitleField';
import { MarkupTextEditor, type MarkupEditorApi } from './MarkupTextEditor';
import { RichTextEditor, type RichEditorApi } from './rich/RichTextEditor';
import { ScrollIndicator } from './ScrollIndicator';
import {
  EDITOR_RAIL_MEDIA_QUERY,
  EditorFormatLayer,
  EditorFormatPill,
  EditorFormatSpacer,
} from './EditorFormatRails';
import { ChapterLeading } from './ChapterLeading';
import { useEditorPrefs } from '../../hooks/useEditorPrefs';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useUiDensity } from '../../hooks/useUiDensity';
import { isMetaRowVisible, setEditorPref } from '../../utils/uiPrefs';
import type { EditorMarkId } from '../../utils/editorMarkup';
import { subscribeAppCommands } from '../../utils/commandBus';
import { isAssistantBook, resolveRunStages } from '../../utils/pipelineResolve';
import { isStageDone } from '../../utils/stageStatus';
import { useChapterIllustrationInsert } from '../../hooks/useChapterIllustrationInsert';
import { AssistEmptyState } from './AssistEmptyState';
import { StyleMarkToolbar } from './StyleMarkToolbar';
import { useStyleMarkSelection } from './useStyleMarkSelection';
import { ChapterHistoryDialog } from './ChapterHistoryDialog';
import { ChapterEpigraphDialog } from './ChapterEpigraphField';
import { EditorSearchBar } from './EditorSearchBar';
import { useEditorSearch } from './useEditorSearch';
import { EDITOR_COLUMN_MAX } from './workspaceChrome';
import { cn } from '@/lib/utils';

interface ChapterEditorProps {
  chapter: Chapter;
  /** Режим фокусировки: только содержание, без лишних деталей. */
  zenMode?: boolean;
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
 * что именно ещё не записано. Журнал версий и откат — в `ChapterHistoryDialog`.
 */
export const ChapterEditor: React.FC<ChapterEditorProps> = ({ chapter }) => {
  const [content, setContent] = useState(chapter.content || '');
  // Журнал версий и откат живут в `ChapterHistoryDialog`: здесь только «открыт
  // ли он» — состояние приходит командой шины из меню «…».
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const currentBook = useBookStore(state => state.currentBook);
  const bookId = currentBook?.id ?? null;

  const contentTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Черновик-щит: таймер записи и адрес (книга+глава) на момент правки. Адрес
  // держим ref'ом: на размонтировании старой главы он ещё указывает на неё.
  const draftTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftKeyRef = useRef<{ bookId: string; chapterId: string } | null>(null);
  // Актуальные значения для флашера и команд шины (не зависят от перерисовки).
  const contentRef = useRef(content);
  const chapterIdRef = useRef(chapter.id);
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
  // Колонку `#` решает ШИРИНА, а не плотность: на планшете плотность «full», но
  // 72px (рейл + спейсер) у строки текста там лишние. См. `EditorFormatRails`.
  const wideEditor = useMediaQuery(EDITOR_RAIL_MEDIA_QUERY);
  const richApi = useRef<RichEditorApi | null>(null);
  const markupApi = useRef<MarkupEditorApi | null>(null);
  // Режим нужен обработчику команды шины, подписанному один раз: ref не устаревает.
  const editorModeRef = useRef(editorPrefs.mode);
  editorModeRef.current = editorPrefs.mode;
  const frameRef = useRef<HTMLDivElement | null>(null);
  // Выделение → метка стиля: панель, её место и запись в книгу — в хуке.
  const styleSelection = useStyleMarkSelection({
    chapterId: chapter.id,
    mode: editorPrefs.mode,
    frameRef,
    richApi,
    markupApi,
  });
  // Узел прокрутки текста (поле того режима, который сейчас показан): на него
  // подписан внешний `ScrollIndicator`.
  const [scrollHost, setScrollHost] = useState<HTMLElement | null>(null);

  const applyMark = (mark: EditorMarkId) => {
    if (editorPrefs.mode === 'rich') richApi.current?.applyMark(mark);
    else markupApi.current?.applyMark(mark);
  };

  /** Свёрнутость рейла `#` — предпочтение устройства, живёт в Настройках. */
  const toggleRail = () => setEditorPref('railCollapsed', !editorPrefs.railCollapsed);

  useEffect(() => {
    contentRef.current = content;
  }, [content]);

  useEffect(() => {
    chapterIdRef.current = chapter.id;
    draftKeyRef.current = bookId ? { bookId, chapterId: chapter.id } : null;
    // Новая глава в редакторе: статус начинается с «Сохранено».
    useEditorStatusStore.getState().reset(chapter.id);
  }, [chapter.id, bookId]);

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
    });
    // Аварийный черновик пишется синхронно на pagehide/уходе в фон — после
    // основного флашера. Даже если сброс в IndexedDB не успеет подтвердиться,
    // хвост набора останется в черновике и banner предложит его вернуть.
    registerEmergencyDraftFlusher(() => {
      const bookId = useBookStore.getState().currentBook?.id;
      const chapterId = chapterIdRef.current;
      const value = contentRef.current;
      if (bookId && value.trim()) saveEditorDraft(bookId, chapterId, value);
    });
    return () => {
      registerContentFlusher(null);
      registerEmergencyDraftFlusher(null);
    };
  }, []);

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

  const volume = countVolume(content);
  const showMetaRow = isMetaRowVisible(editorPrefs, isCompact);

  /**
   * Контур «Я пишу сам»: подсказка вместо «используйте агента „Написать текст“».
   * Кнопка запускает первый незакрытый этап-помощник — тот же `run-agent`, что и
   * у чипсов, поэтому второго пути запуска не появляется.
   */
  const assistantMode = isAssistantBook(currentBook);
  const nextAssistantStage = assistantMode && currentBook
    ? resolveRunStages(currentBook).find(
        stage => !isStageDone(stage, currentBook, chapter)
      )
    : undefined;

  const editorPlaceholder = assistantMode
    ? 'Напишите главу — помощники проверят её, когда текст появится…'
    : 'Начните писать текст главы или используйте агента «Написать текст»…';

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
  const openEpigraphDialog = () => setEpigraphOpen(true);

  /** Верх полотна: телефон — название внутри текста, иначе — закреплён сверху. */
  const leading = (
    <ChapterLeading chapter={chapter} compact={isCompact} onEditEpigraph={openEpigraphDialog} />
  );

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Название главы и текст: одна колонка по центру. Рейл `#` лежит в этой
          же нескролливающейся зоне, поэтому инструменты всегда на виду, а
          скроллится только текст.
          Раскладка — «рейл | поле | невидимый спейсер»: поле центрируется по
          панели редактора, не уезжая вправо из-за рейла. На мобиле спейсер
          скрыт — колонка занимает всю ширину, рейл остаётся слева. */}
      <div
        data-testid="chapter-editor-row"
        className="flex min-h-0 flex-1 justify-center overflow-clip"
      >
        <EditorFormatLayer
          wide={wideEditor}
          prefs={editorPrefs}
          onFormat={applyMark}
          onInsertImage={pickImage}
          onEpigraph={openEpigraphDialog}
          onToggleCollapsed={toggleRail}
        />

        <div data-testid="chapter-editor-column" className={cn('flex h-full min-h-0', EDITOR_COLUMN_MAX)}>
          <div className="relative flex min-h-0 flex-1 flex-col px-4 pb-2 pt-1.5 sm:px-10 sm:pt-2">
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
                тот же тон `zinc-200/60`, что у рейла `#`. Рамка одна: второй
                контур (12px внутри) убран, поэтому нет двух концентрических углов.
                Полоса прокрутки вынесена из рамки — `ScrollIndicator` в отступе
                панели. `-mx-3 px-3` гасит отступ: первая строка остаётся
                выровненной по названию главы, а не съезжает. */}
            <div
              ref={frameRef}
              data-testid="chapter-text-frame"
              onMouseUp={styleSelection.handleSelectionEvent}
              onKeyUp={styleSelection.handleSelectionEvent}
              className={cn(
                'relative -mx-3 flex min-h-0 flex-1 flex-col rounded-2xl border border-transparent px-3 py-1.5 transition-colors hover:border-zinc-200/60 focus-within:border-zinc-200/60 dark:hover:border-zinc-800/60 dark:focus-within:border-zinc-800/60',
                // До `lg` пилюля форматирования плавает поверх текста, поэтому
                // редактор получает нижний отступ — последние строки не уезжают
                // под неё. Отступ решает CSS, а не JS: рамка сама «знает» ширину.
                'pb-12 lg:pb-1.5'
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
              {/* До `lg`: инструменты форматирования — плавающая пилюля в углу
                  текста, а не полоса на всю ширину и не колонка слева. */}
              <EditorFormatPill
                wide={wideEditor}
                onFormat={applyMark}
                onInsertImage={pickImage}
                onEpigraph={openEpigraphDialog}
              />
              {/* Метка стиля: панель не модал, слой z-30, выделение не блокирует */}
              {styleSelection.pendingMark ? (
                <StyleMarkToolbar
                  quote={styleSelection.pendingMark.quote}
                  variant={editorPrefs.mode === 'rich' ? 'floating' : 'docked'}
                  offset={{
                    top: styleSelection.pendingMark.top,
                    left: styleSelection.pendingMark.left,
                  }}
                  onMark={styleSelection.recordMark}
                  onNote={styleSelection.recordNote}
                  onClose={styleSelection.close}
                />
              ) : null}
              <ScrollIndicator
                scrollRef={scrollHost}
                className="inset-y-1.5 right-[-8px] w-1.5 sm:right-[-14px]"
              />
            </div>
          </div>
        </div>

        {/* Невидимый спейсер той же ширины, что рейл: держит поле по центру. */}
        <EditorFormatSpacer wide={wideEditor} />
      </div>

      {/* Футер: счётчики объёма (клик — выбор) и время чтения. */}
      {showMetaRow && <ChapterMetaRow volume={volume} />}

      {/* Эпиграф: единственный вход правки — инструмент рейла или пилюли. */}
      <ChapterEpigraphDialog
        chapter={chapter}
        open={epigraphOpen}
        onOpenChange={setEpigraphOpen}
      />

      {/* Журнал версий и откат: открывается командой из меню «…» */}
      <ChapterHistoryDialog
        open={isHistoryOpen}
        onOpenChange={setIsHistoryOpen}
        chapter={chapter}
        content={content}
      />
    </div>
  );
};
