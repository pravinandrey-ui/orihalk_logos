/**
 * Мастер импорта сторонней книги: шаги, переходы и запись книги.
 *
 * Состояние черновика живёт в `useBookImportStore`, исполнение — в
 * `utils/bookImport/run.ts`. Здесь только связка: разбор файла, переходы,
 * выборы пользователя и единственный вызов записи (`applyImportedBook`).
 *
 * Почему шаги не пропускаются вперёд: «Анализ» без наборов и «Результат» без
 * метаданных — это состояния, которые нечем отрисовать. Задний ход разрешён
 * всегда, кроме идущего прогона: обнулять наборы на полуслове нельзя.
 *
 * Сохранность работы:
 *  - закрытие мастера (Esc, клик мимо, «Отмена») **сворачивает** его: черновик
 *    сохраняется, а идущий разбор продолжается — прогон живёт в
 *    `utils/bookImport/run.ts` и пишет в тот же стор, поэтому повторное открытие
 *    показывает реальное состояние, а не пустой старт;
 *  - «Начать заново» — единственный путь сброса (`resetBookImportDraft`);
 *  - повторное чтение файла при разобранных наборах спрашивает и называет числа;
 *  - запись книги удаляет черновик (`setCreated` в сторе).
 *
 * Шаг «Стиль» стоит между «Главами» и «Анализом»: манера, образцы, правила и
 * объёмные ориентиры считаются по уже размеченным главам, поэтому до правки
 * границ его показывать бессмысленно.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, BookOpen } from 'lucide-react';
import { ModalShell } from '@/components/ui/modal-shell';
import { cn } from '@/lib/utils';
import { resetBookImportDraft, useBookImportStore } from '../../../stores/useBookImportStore';
import type { ImportedBookMeta } from '../../../types/bookImport';
import { useBookStore } from '../../../stores/useBookStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { useInterfaceMode } from '../../../hooks/useInterfaceMode';
import { parseManuscriptFile } from '../../../utils/manuscriptImport';
import { BookImportError } from '../../../utils/bookImport/limits';
import { reportError } from '../../../utils/errorReporter';
import { askConfirm } from '../../../utils/confirmAction';
import { getBookImportPrefs, setBookImportPrefs } from '../../../utils/uiPrefs';
import { resolveBookImportChannel } from '../../../utils/bookImport/channel';
import { getSessionChannel } from '../../../utils/launchChannel';
import { planImportWindows } from '../../../utils/bookImport/plan';
import { mergeImportedDiffs } from '../../../utils/bookImport/apply';
import { buildImportPayload, diffsFromResults } from '../../../utils/bookImport/payload';
import { deriveStyleHints } from '../../../utils/bookImport/styleHints';
import { loadDraft, type BookImportDraft } from '../../../utils/bookImport/draft';
import {
  cancelImport,
  currentModelLabel,
  externalPromptForStage,
  promptForWindow,
  retryCurrentWindow,
  skipCurrentWindow,
  startImportAnalysis,
  submitExternalMeta,
  submitExternalWindow,
} from '../../../utils/bookImport/run';
import { SessionStepper } from './SessionStepper';
import { BOOK_IMPORT_STEPS } from './bookImportSteps';
import { FileStep } from './steps/FileStep';
import { ChaptersStep } from './steps/ChaptersStep';
import { StyleStep } from './steps/StyleStep';
import { AnalysisStep } from './steps/AnalysisStep';
import { ReviewStep } from './steps/ReviewStep';
import { DoneStep } from './steps/DoneStep';
import { DoneLibraryCard } from './steps/DoneLibraryCard';
import { DraftResumeBanner } from './DraftResumeBanner';
import { SessionFooter } from './SessionFooter';
import { collectImportIssues } from '../../../utils/bookImport/payload';

const SCOPE = 'book-import';

interface BookImportSessionProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Перевести приложение в рабочую зону: вызывается кнопкой «Открыть книгу». */
  onOpenBook?: (bookId: string) => void;
}

export const BookImportSession: React.FC<BookImportSessionProps> = ({
  open,
  onOpenChange,
  onOpenBook,
}) => {
  const state = useBookImportStore();
  // Действия стора стабильны: эффекты открытия не должны перезапускаться на
  // каждое изменение черновика.
  const setImportChannel = useBookImportStore(s => s.setChannel);
  const setImportMode = useBookImportStore(s => s.setMode);
  const setImportStyleHints = useBookImportStore(s => s.setStyleHints);
  const { showAi } = useInterfaceMode();
  const applyImportedBook = useBookStore(store => store.applyImportedBook);
  const createdSource = useBookStore(store => store.currentBook?.importSource ?? null);
  // Записанная книга для регистрации жанра и манеры в Библиотеке: жанр и
  // `styleConfig` — данные книги, а не черновика мастера.
  const createdBook = useBookStore(store =>
    state.created && store.currentBook?.id === state.created.bookId ? store.currentBook : null
  );
  const hasKey = useSettingsStore(store => store.hasKeyForProvider(store.getActiveConfig().provider));

  const [file, setFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  /** Файл перечитан в выбранной вручную кодировке: выбор живёт до нового файла. */
  const [encoding, setEncoding] = useState<string>('auto');
  /**
   * Черновик, который подозрительно прочитался: показываем выбор кодировки и не
   * уходим с шага «Файл», пока автор не решит (иначе кракозябры молча станут
   * книгой).
   */
  const [pendingEncoding, setPendingEncoding] = useState(false);
  /** Сохранённый разбор: предлагаем вернуться к нему, а не начинать вслепую. */
  const [resumeDraft, setResumeDraft] = useState<BookImportDraft | null>(null);
  /** Паспорт введён руками, а не принят из ответа чата — честно говорим об этом. */
  const [manualMeta, setManualMeta] = useState(false);

  // Предпочтения (канал и глубина) применяются при открытии: черновик всегда
  // начинается с того, чем пользователь закончил в прошлый раз. Заодно читаем
  // сохранённый разбор — но только если в памяти пусто.
  useEffect(() => {
    if (!open) return;
    const prefs = getBookImportPrefs();
    // Без ИИ импорт работает только детерминированным каналом «Без ИИ»:
    // сессионный/сохранённый api или внешний чат здесь не предлагаются.
    setImportChannel(
      showAi
        ? resolveBookImportChannel(prefs.channel, hasKey, getSessionChannel())
        : 'heuristic'
    );
    setImportMode(prefs.mode);
    setFile(null);
    setParseError(null);
    setCreateError(null);
    setEncoding('auto');
    setPendingEncoding(false);
    setResumeDraft(useBookImportStore.getState().manuscript ? null : loadDraft());
    setManualMeta(false);
  }, [open, hasKey, showAi, setImportChannel, setImportMode]);

  // Восстановленный черновик мог прийти с каналом api/external — без ИИ такой
  // канал не запускаем, независимо от того, откуда он взялся (память, сессия,
  // старый черновик). `resolveBookImportChannel` сам по себе api не форсит, но
  // уважает сохранённый выбор, поэтому здесь его явно перекрываем.
  useEffect(() => {
    if (!showAi && useBookImportStore.getState().channel !== 'heuristic') {
      useBookImportStore.getState().setChannel('heuristic');
    }
  }, [showAi, state.channel]);

  const plan = useMemo(
    () => planImportWindows(state.chapters, state.mode),
    [state.chapters, state.mode]
  );

  const merged = useMemo(
    () => mergeImportedDiffs(diffsFromResults(state.results), state.chapters.length),
    [state.results, state.chapters.length]
  );

  const issues = useMemo(() => collectImportIssues(state.results), [state.results]);

  /**
   * Пустой паспорт для ручного ввода: подставляем только то, что рукопись
   * подсказала сама (имя файла и жанр). Никаких выдуманных синопсисов — шаг
   * «Результат» показывает пустые поля, которые автор заполняет сам.
   */
  const blankMeta = useMemo<ImportedBookMeta>(
    () => ({
      title: state.manuscript?.suggestedTitle?.trim() ?? '',
      genre: state.manuscript?.suggestedGenre ?? '',
      synopsis: '',
      kind: 'book',
    }),
    [state.manuscript]
  );
  const reviewMeta = state.meta ?? blankMeta;

  /**
   * Наблюдения стиля считаются по текущим главам: правка границ сбрасывает
   * черновик стиля (`styleHints: null`), и шаг пересчитывает его заново — иначе
   * предпросмотр описывал бы другую книгу.
   */
  const genre = state.meta?.genre ?? state.manuscript?.suggestedGenre ?? '';
  const kind = state.meta?.kind;
  useEffect(() => {
    if (!open || state.step !== 'style' || state.styleHints) return;
    if (state.chapters.length === 0) return;
    setImportStyleHints(deriveStyleHints({ chapters: state.chapters, genre, kind }));
  }, [open, state.step, state.styleHints, state.chapters, genre, kind, setImportStyleHints]);

  const promptState = useMemo(
    () => ({
      channel: state.channel,
      windows: state.windows,
      results: state.results,
      meta: state.meta,
      chapters: state.chapters,
      mode: state.mode,
      manuscript: state.manuscript,
      activeWindow: state.activeWindow,
    }),
    [
      state.channel,
      state.windows,
      state.results,
      state.meta,
      state.chapters,
      state.mode,
      state.manuscript,
      state.activeWindow,
    ]
  );
  // Промпт пересобирается при смене канала, набора или результатов.
  const external = useMemo(() => externalPromptForStage(promptState), [promptState]);

  const runParse = useCallback(
    async (chosen: string, keepOnSuspect: boolean) => {
      if (!file) return;
      const current = useBookImportStore.getState();
      // Чтение файла заново сбрасывает разбор наборов: спрашиваем и называем
      // числа, иначе работа исчезает молча.
      if (current.results.length > 0) {
        const ok = await askConfirm({
          title: 'Прочитать файл заново?',
          description:
            `Разбор наборов будет сброшен: разобрано ${current.results.length} из ` +
            `${current.windows.length}. Метаданные и наблюдения стиля тоже пропадут.`,
          confirmLabel: 'Прочитать заново',
          danger: true,
        });
        if (!ok) return;
      }
      setParsing(true);
      setParseError(null);
      try {
        const manuscript = await parseManuscriptFile(file, chosen === 'auto' ? undefined : chosen);
        const suspect = manuscript.warnings.some(item => item.code === 'encoding-suspect');
        if (suspect && keepOnSuspect) {
          // Не уходим с шага «Файл»: автор выбирает кодировку и перечитывает.
          setPendingEncoding(true);
          return;
        }
        setPendingEncoding(false);
        useBookImportStore.getState().loadManuscript(manuscript);
      } catch (error: unknown) {
        const message =
          error instanceof BookImportError
            ? error.message
            : reportError(error, SCOPE, { silent: true }).userMessage;
        setParseError(message);
        setPendingEncoding(false);
      } finally {
        setParsing(false);
      }
    },
    [file]
  );

  const handleParse = useCallback(() => {
    void runParse(encoding, true);
  }, [runParse, encoding]);

  /**
   * Безопасный выход без ответа «Паспорта книги»: создаём пустой паспорт и
   * уходим на шаг «Результат», где поля можно заполнить руками. Разбор наборов,
   * замечания, стиль и сам файл не трогаем — «Начать заново» здесь ни при чём.
   * Во время API-прогона ручной ввод не предлагаем, чтобы не гоняться с фоном.
   */
  const handleFillMeta = useCallback(() => {
    const current = useBookImportStore.getState();
    if (current.status === 'running' || current.chapters.length === 0) return;
    setManualMeta(true);
    if (!current.meta) {
      const suggested = current.manuscript;
      current.setMeta({
        title: suggested?.suggestedTitle?.trim() ?? '',
        genre: suggested?.suggestedGenre ?? '',
        synopsis: '',
        kind: 'book',
      });
    }
    useBookImportStore.getState().setStep('review');
  }, []);

  /** Правка полей результата работает и для паспорта, введённого вручную. */
  const patchReviewMeta = useCallback(
    (patch: Partial<ImportedBookMeta>) => {
      const current = useBookImportStore.getState();
      if (current.meta) current.patchMeta(patch);
      else current.setMeta({ ...blankMeta, ...patch });
    },
    [blankMeta]
  );

  const handleCreate = useCallback(() => {
    if (!state.manuscript) return;
    // Ручной ввод может ещё не быть записан в стор (автор перешёл на шаг из
    // старого черновика без паспорта): используем то же значение, что видят поля.
    const meta = state.meta ?? blankMeta;
    if (!meta.title.trim()) return;
    setCreateError(null);
    const payload = buildImportPayload({
      meta,
      chapters: state.chapters,
      results: state.results,
      manuscript: state.manuscript,
      mode: state.mode,
      channel: state.channel,
      model: state.channel === 'api' ? currentModelLabel() : undefined,
      styleHints: state.styleHints,
      // Игнорированные замечания в книгу не едут: фильтр — в сборщике нагрузки.
      issueDecisions: state.issueDecisions,
    });
    const result = applyImportedBook(payload);
    if (!result.success || !result.result) {
      const message = result.error || 'Не удалось записать книгу.';
      setCreateError(message);
      reportError(new Error(message), SCOPE, { silent: true });
      return;
    }
    state.setCreated(result.result);
  }, [state, blankMeta, applyImportedBook]);

  /**
   * Приём ответа внешнего чата. Ошибку разбора объясняет `run.ts` инлайном:
   * текст остаётся в поле, поэтому черновик ответа очищаем только при успехе.
   */
  const handleAccept = useCallback(
    (raw: string) => {
      try {
        const ok =
          external?.stage === 'meta' ? submitExternalMeta(raw) : submitExternalWindow(raw);
        if (ok) {
          if (external?.stage === 'meta') setManualMeta(false);
          useBookImportStore.getState().setAnswerDraft('');
        }
      } catch (error: unknown) {
        reportError(error, SCOPE, { silent: true });
      }
    },
    [external]
  );

  const stepIndex = BOOK_IMPORT_STEPS.findIndex(item => item.id === state.step);
  const running = state.status === 'running';

  /**
   * Закрытие: **свернуть**, а не оборвать. Прогон идёт в `utils/bookImport/run.ts`
   * и пишет в тот же стор, поэтому закрытая модалка не блокирует работу и не
   * теряет результат — повторное открытие показывает реальное состояние.
   * Остановить прогон можно кнопкой «Остановить», «Начать заново» — единственный
   * путь сброса.
   */
  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!next) useBookImportStore.getState().closeImport();
      onOpenChange(next);
    },
    [onOpenChange]
  );

  const restart = () => {
    // Сброс — единственный путь, который действительно обрывает прогон: иначе
    // фоновый цикл продолжил бы писать в уже очищенное состояние.
    if (useBookImportStore.getState().status === 'running') cancelImport();
    resetBookImportDraft();
    setResumeDraft(null);
    setFile(null);
    setParseError(null);
    setCreateError(null);
    setEncoding('auto');
    setPendingEncoding(false);
    setManualMeta(false);
  };

  const footer = (
    <SessionFooter
      step={state.step}
      channel={state.channel}
      running={running}
      parsing={parsing}
      hasFile={!!file}
      rightsConfirmed={state.rightsConfirmed}
      chapterCount={state.chapters.length}
      resultsCount={state.results.length}
      windowsCount={state.windows.length}
      metaReady={!!state.meta}
      canCreate={!!reviewMeta.title.trim()}
      onClose={() => handleOpenChange(false)}
      onParse={handleParse}
      onStep={next => state.setStep(next)}
      onStart={() => void startImportAnalysis()}
      onFillMeta={handleFillMeta}
      onCreate={handleCreate}
    />
  );

  return (
    <ModalShell
      open={open}
      onOpenChange={handleOpenChange}
      size="4xl"
      icon={<BookOpen className="h-5 w-5" />}
      title="Загрузить рукопись"
      description="Сторонняя рукопись → главы → стиль → анализ → книга в вашей библиотеке; Библия — если анализ её собрал"
      // На шаге «Анализ» тело не скроллится: прокрутка живёт в колонках шага
      // (у списка наборов и у панели — своя). Иначе прокрутка была бы в
      // прокрутке, а промпт с полем вставки уезжал бы вместе со списком.
      // Flex-колонка нужна не для красоты: шаг забирает остаток высоты тела
      // (`sm:flex-1`), поэтому он не выпирает за шапку и футер модалки.
      bodyClassName={cn(
        'space-y-4 p-6',
        // Две колонки со своими прокрутками — только от `lg`: на `sm`–`md`
        // двухколоночный режим давал вторую вертикальную полосу (тело и колонки
        // скроллились одновременно).
        state.step === 'analysis' && 'lg:flex lg:flex-col lg:overflow-hidden'
      )}
      footer={footer}
    >
      <SessionStepper
        step={state.step}
        stepIndex={stepIndex}
        running={running}
        showRestart={
          !!state.manuscript && (state.step === 'analysis' || state.step === 'review')
        }
        onStep={next => state.setStep(next)}
        onRestart={restart}
      />

      {resumeDraft && state.step === 'file' && (
        <DraftResumeBanner
          draft={resumeDraft}
          onResume={() => {
            state.hydrate(resumeDraft);
            setResumeDraft(null);
          }}
          onRestart={restart}
        />
      )}

      {state.error && state.step !== 'analysis' && (
        <p
          role="alert"
          className="flex items-start gap-1.5 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-2xs text-destructive"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{state.error}</span>
        </p>
      )}

      {state.step === 'file' && (
        <FileStep
          file={file}
          parsing={parsing}
          error={parseError}
          rightsConfirmed={state.rightsConfirmed}
          encoding={encoding}
          encodingSuspect={pendingEncoding}
          onEncoding={setEncoding}
          onReparse={() => void runParse(encoding, false)}
          onKeepAnyway={() => void runParse(encoding, false)}
          onPick={picked => {
            setFile(picked);
            setParseError(null);
            setEncoding('auto');
            setPendingEncoding(false);
          }}
          onRights={state.confirmRights}
        />
      )}

      {state.step === 'chapters' && state.manuscript && (
        <ChaptersStep
          manuscript={state.manuscript}
          markup={state.markup}
          chapters={state.chapters}
          warnings={state.warnings}
          mode={state.mode}
          channel={state.channel}
          hasKey={hasKey}
          showAi={showAi}
          plan={plan}
          analyzedWindows={state.results.length}
          positionRef={state.scroll}
          canUndo={state.history.length > 0}
          canRedo={state.future.length > 0}
          onStartChapter={state.startChapterAt}
          onRemoveMark={state.removeChapterMark}
          onRenameMark={state.renameChapterAt}
          onToggleHeading={state.toggleHeadingAt}
          onSetBookStart={state.setBookStartAt}
          onMerge={state.mergeChapterAt}
          onSplit={state.splitChapterAt}
          onUndo={state.undoMarks}
          onRedo={state.redoMarks}
          onRebuildFromParsed={state.rebuildFromParsed}
          onRebuildStrict={state.rebuildStrict}
          onMode={mode => {
            state.setMode(mode);
            setBookImportPrefs({ mode });
          }}
          onChannel={channel => {
            state.setChannel(channel);
            setBookImportPrefs({ channel });
          }}
        />
      )}

      {state.step === 'style' && state.styleHints && (
        <StyleStep
          hints={state.styleHints}
          genre={genre}
          // Без ИИ строка «Ключа API нет…» не нужна: наблюдения и так считаются
          // по тексту. `hasKey` здесь — только emulate presence, ничего не вызывает.
          hasKey={showAi ? hasKey : true}
          onChange={state.patchStyleHints}
        />
      )}

      {state.step === 'style' && !state.styleHints && (
        <p className="rounded-xl bg-muted/50 px-3 py-2 text-2xs text-muted-foreground">
          В рукописи нет глав — наблюдения стиля считать не по чему. Вернитесь к шагу «Главы».
        </p>
      )}

      {state.step === 'analysis' && (
        <AnalysisStep
          channel={state.channel}
          status={state.status}
          error={state.error}
          note={state.note}
          windows={state.windows}
          results={state.results}
          activeWindow={state.activeWindow}
          answerDraft={state.answerDraft}
          issueDecisions={state.issueDecisions}
          metaDone={!!state.meta}
          onFocusWindow={state.focusWindow}
          onDecideIssue={state.decideIssue}
          onAnswerDraft={state.setAnswerDraft}
          onAccept={handleAccept}
          onRetry={() => void retryCurrentWindow()}
          onSkip={skipCurrentWindow}
          onCancel={cancelImport}
          promptForWindow={window =>
            state.channel === 'external' ? promptForWindow(window) : null
          }
          metaPrompt={external?.stage === 'meta' ? external.text : null}
        />
      )}

      {state.step === 'review' && (
        <>
          {manualMeta && (
            <p
              data-testid="book-import-manual-meta-note"
              className="rounded-xl bg-muted/50 px-3 py-2 text-2xs text-muted-foreground"
            >
              Паспорт книги заполняется вручную: ответ чата с метаданными не был принят. Разбор
              глав и наборов сохранён.
            </p>
          )}
          <ReviewStep
            meta={reviewMeta}
            chapters={state.chapters}
            entities={merged.entities}
            styleHints={state.styleHints}
            issues={issues}
            issueDecisions={state.issueDecisions}
            onDecideIssue={state.decideIssue}
            heuristic={state.channel === 'heuristic'}
            onPatch={patchReviewMeta}
          />
          {createError && (
            <p
              role="alert"
              data-testid="book-import-create-error"
              className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-2xs text-destructive"
            >
              {createError}
            </p>
          )}
        </>
      )}

      {state.step === 'done' && state.created && (
        <>
          <DoneStep
            result={state.created}
            source={createdSource}
            onOpenBook={() => {
              handleOpenChange(false);
              onOpenBook?.(state.created!.bookId);
            }}
            onRestart={restart}
          />
          {/* «Жанр и манера — в Библиотеке»: тумблер включён, снятие возвращает
              список к состоянию до регистрации. */}
          <DoneLibraryCard book={createdBook} />
        </>
      )}
    </ModalShell>
  );
};
