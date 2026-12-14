import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Book } from '../../types/book';
import { askConfirm } from '../../utils/confirmAction';
import { FinaleAuditResult, FinaleMode, FinalePlanResult } from '../../types/finale';
import {
  assessFinaleDistance,
  finaleCompletenessBasis,
  isFinaleWritten,
  resolveFinaleConfig,
} from '../../utils/finaleControl';
import { chaptersGenitive, countLabel } from '../../utils/pluralize';
import { runFinaleAudit, runFinalizer } from '../../agents/runner';
import { launchMetaChannel } from '../../utils/launchChannel';
import { seriesContextFromMeta } from '../../types/series';
import { MetaChatDialog } from './MetaChatDialog';
import { useFinaleChatTasks } from '../../hooks/useFinaleChatTasks';
import { SegmentedControl } from '../ui/segmented-control';
import { useBookStore } from '../../stores/useBookStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { FinaleAuditPanel } from './FinaleAuditPanel';
import { FinaleModeStep } from './FinaleModeStep';
import { FinalePlanStep, type FinaleApplyMode } from './FinalePlanStep';
import { getErrorMessage } from '../../utils/errors';
import { reportError } from '../../utils/errorReporter';
import { showSuccess } from '../../utils/toast';
import { emitAppCommand } from '../../utils/commandBus';
import { cn } from '@/lib/utils';
import {
  AlertCircle,
  CheckCircle2,
  Flag,
  Loader2,
  RefreshCw,
  Sparkles,
  Wand2,
} from 'lucide-react';

export type FinaleStep = 'mode' | 'plan' | 'audit';

interface FinaleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  book: Book | null;
  hasKey: boolean;
  /** Диалог открыт непрерывным прогоном: после закрытия прогон продолжится. */
  fromContinuous?: boolean;
  /** Глава, после которой прогон попросил финализацию (для копирайта диалога). */
  pendingChapterNumber?: number;
  /** Стартовый шаг: выбор режима, готовый план или сразу аудит. */
  initialStep?: FinaleStep;
  /**
   * Диалог завершён (план применён или просто закрыт). `continueWith` — автор
   * выбрал дописать добавленные планом главы в этом же прогоне.
   */
  onFinished: (applied: boolean, continueWith?: boolean) => void;
}

/**
 * Позиция тома берётся из данных приложения (`bookList`), а не угадывается по
 * книге: только там видно, есть ли у серии следующий том. Без этого финализатор
 * закрывает сквозные арки в первом томе или оставляет их в последнем.
 */
function seriesContextOf(book: Book): ReturnType<typeof seriesContextFromMeta> {
  if (!book.seriesId) return null;
  return seriesContextFromMeta(useBookStore.getState().bookList, book.seriesId, book.id);
}

/**
 * Диалог «Финализация книги» — **два** шага: тип финала → план завершения.
 *
 * Раньше штатный путь вёл третьим шагом в аудит: простыня данных, пять кнопок
 * внизу и блок «Отметить книгу завершённой» — три решения в одном экране.
 * Теперь «Применить план» — фиксация решения: диалог закрывается с тостом, а
 * аудит живёт отдельным входом из меню строки рабочей зоны (`initialStep="audit"`),
 * там же — отметка завершённости и «оставить крючком».
 *
 * Применение плана к главам книги остаётся здесь; сам факт закрытия линий
 * по-прежнему фиксирует Хранитель мира по тексту (`finaleControl` его не знает).
 */
export const FinaleDialog: React.FC<FinaleDialogProps> = ({
  open,
  onOpenChange,
  book,
  hasKey,
  fromContinuous,
  pendingChapterNumber,
  initialStep = 'mode',
  onFinished,
}) => {
  const finaleLlm = useSettingsStore(state => state.finaleLlm);
  const completedAt = useBookStore(state => state.currentBook?.completedAt);
  const bookList = useBookStore(state => state.bookList);

  const [step, setStep] = useState<FinaleStep>(initialStep);
  const [mode, setMode] = useState<FinaleMode>('closed');
  const [maxOpenThreads, setMaxOpenThreads] = useState(1);
  const [autoFinalize, setAutoFinalize] = useState(true);
  /** Одно решение о применении вместо двух чекбоксов. */
  const [applyMode, setApplyMode] = useState<FinaleApplyMode>('full');
  const [shrink, setShrink] = useState(false);
  const [plan, setPlan] = useState<FinalePlanResult | null>(null);
  const [audit, setAudit] = useState<FinaleAuditResult | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);
  /**
   * Канал ИИ-части финала. Стартовое значение — от шва (сессия рабочей зоны →
   * провенанс → настройка), а выбор сегментом внутри диалога сильнее: это и есть
   * «иное в конкретном месте».
   */
  const [channel, setChannel] = useState<'api' | 'external'>(() =>
    book ? launchMetaChannel(book, 'finalizer') : 'external'
  );
  const channelRef = useRef(channel);
  channelRef.current = channel;

  const channelExternal = channel === 'external';
  const llmAvailable = hasKey && finaleLlm && !channelExternal;
  // ИИ-аудит включается только после последней главы: до неё показываем контроль
  // движения к финалу, а не оценку ненаписанной книги.
  const finaleWritten = book ? isFinaleWritten(book) : false;
  const distance = book ? assessFinaleDistance(book) : null;
  const series = book?.seriesId
    ? seriesContextFromMeta(bookList, book.seriesId, book.id)
    : null;
  const completenessBasis = book ? finaleCompletenessBasis(book, series) : 'chapters';

  // Чат-шаги плана и аудита: состояние задач — в хуке, шаги диалога — здесь.
  const {
    planChatTask,
    auditChatTask,
    openPlanTask,
    openAuditTask,
    applyPlan,
    applyAudit,
    closePlanTask,
    closeAuditTask,
  } = useFinaleChatTasks({
    open,
    bookId: book?.id,
    mode,
    maxOpenThreads,
    autoFinalize,
    onPlanApplied: result => {
      setPlan(result);
      setApplied(false);
      setStep('plan');
    },
    onAuditApplied: setAudit,
  });

  // Свежая книга для сброса: объект меняется на каждом апдейте стора — читаем через ref.
  const bookRef = useRef<Book | null>(book);
  useEffect(() => {
    bookRef.current = book;
  }, [book]);
  // `runAudit` мемоизирован без deps, поэтому задание аудита берём через ref —
  // иначе в чат уедет режим первого рендера, а не выбранный в диалоге.
  const openAuditTaskRef = useRef(openAuditTask);
  openAuditTaskRef.current = openAuditTask;
  /**
   * Отчёт аудита: только стор и сеттеры — ссылка стабильна, её можно держать в
   * deps. `channelOverride` нужен смене канала: `channelRef` обновляется при
   * рендере, поэтому сразу после `setChannel` он ещё старый, а аудит уже обязан
   * считаться выбранным каналом.
   */
  const runAudit = useCallback(async (channelOverride?: 'api' | 'external') => {
    const currentBook = useBookStore.getState().currentBook;
    if (!currentBook) return;
    const resolved = resolveFinaleConfig(currentBook);
    const seriesInfo = seriesContextOf(currentBook);
    // Внешний канал: ИИ-аудит выполняется в чате, API не вызывается.
    if ((channelOverride ?? channelRef.current) === 'external') {
      openAuditTaskRef.current(currentBook, seriesInfo);
      return;
    }
    setIsBusy(true);
    setError(null);
    try {
      const result = await runFinaleAudit(currentBook, resolved.mode, resolved.maxOpenThreads, {
        channel: 'api',
        series: seriesInfo,
      });
      setAudit(result);
    } catch (e) {
      setError(getErrorMessage(e));
      reportError(e, 'workspace.finale-audit', { silent: true });
    } finally {
      setIsBusy(false);
    }
  }, []);
  /**
   * Смена канала — смена того, **как** выполняется ИИ-часть, а не только подписи
   * кнопки. На шаге аудита она пересчитывает отчёт выбранным каналом и закрывает
   * незавершённую чат-задачу: иначе переключатель на этом шаге был бы мёртвым —
   * аудит уже ушёл в чат, а переключение ничего не меняло.
   */
  const handleChannelChange = (next: 'api' | 'external') => {
    setChannel(next);
    if (step !== 'audit') return;
    closeAuditTask();
    void runAudit(next);
  };

  // Сброс состояния при каждом открытии под текущую книгу.
  useEffect(() => {
    if (!open) return;
    const resolved = resolveFinaleConfig(bookRef.current);
    setStep(initialStep);
    setMode(resolved.mode);
    setMaxOpenThreads(resolved.maxOpenThreads);
    setAutoFinalize(resolved.autoFinalize);
    setApplyMode('full');
    setShrink(false);
    setPlan(resolved.lastPlan ?? null);
    setAudit(null);
    setError(null);
    setApplied(false);
    setChannel(bookRef.current ? launchMetaChannel(bookRef.current, 'finalizer') : 'external');
  }, [open, book?.id, initialStep]);
  // Вход сразу на шаг аудита (пункт меню «Аудит финала…») — считаем отчёт.
  useEffect(() => {
    if (!open || initialStep !== 'audit') return;
    void runAudit();
  }, [open, initialStep, runAudit]);
  // План без предложений по главам (модель ничего не назвала или это
  // детерминированный фолбэк): менять в книге нечего, поэтому по умолчанию
  // применяем «только план» — решение сохраняется, главы не трогаются.
  useEffect(() => {
    if (plan?.empty) setApplyMode('plan');
  }, [plan]);

  const currentChapterCount = book?.chapters.length ?? 0;
  const planTargetCount = plan && plan.chapterCountDelta < 0
    ? Math.max(1, currentChapterCount + plan.chapterCountDelta)
    : currentChapterCount;

  const handlePropose = async () => {
    const currentBook = useBookStore.getState().currentBook;
    if (!currentBook) return;
    useBookStore.getState().updateFinaleConfig({ mode, maxOpenThreads, autoFinalize });
    const seriesInfo = seriesContextOf(currentBook);
    // Внешний канал: вместо API-вызова отдаём собранный промпт в чат-шаг.
    if (channel === 'external') {
      openPlanTask(currentBook, seriesInfo);
      return;
    }
    setIsBusy(true);
    setError(null);
    try {
      const result = await runFinalizer(currentBook, mode, maxOpenThreads, {
        channel: 'api',
        series: seriesInfo,
      });
      setPlan(result);
      setApplied(false);
      setStep('plan');
    } catch (e) {
      // Инлайн-ошибка в диалоге — единственный показ (раньше дублировался тостом).
      setError(getErrorMessage(e));
      reportError(e, 'workspace.finale-propose', { silent: true });
    } finally {
      setIsBusy(false);
    }
  };

  /** Применить план и **закрыть** диалог: аудит сюда больше не входит. */
  const handleApply = (continueWith?: boolean) => {
    const store = useBookStore.getState();
    const currentBook = store.currentBook;
    if (!currentBook || !plan) return;

    const targetChapterCount =
      shrink && plan.chapterCountDelta < 0
        ? Math.max(1, currentBook.chapters.length + plan.chapterCountDelta)
        : undefined;

    store.applyFinalePlan(plan, {
      applyChapterChanges: applyMode === 'full',
      targetChapterCount,
    });
    store.updateFinaleConfig({ mode, maxOpenThreads, autoFinalize, lastPlan: plan });
    setApplied(true);
    showSuccess(
      applyMode === 'full' ? 'План завершения применён' : 'План завершения сохранён в книге'
    );
    // «Применить план» — фиксация решения, а не приглашение к следующему экрану.
    onOpenChange(false);
    onFinished(true, continueWith);
  };

  const handleMarkHooked = (names: string[], reason: string) => {
    if (names.length === 0) return;
    useBookStore.getState().markPlotLinesAsHook(names, reason);
    showSuccess(`Оставлено крючком линий: ${names.length}`);
    void runAudit();
  };

  /**
   * Закрытие арки фиксирует Хранитель мира по тексту главы — из аудита можно
   * только запустить этот этап. Диалог закрывается, глава с развязкой
   * становится активной; прогон продолжается привычным путём пайплайна.
   */
  const handleRunWorldStage = () => {
    const store = useBookStore.getState();
    const current = store.currentBook;
    if (!current) return;
    const written = [...current.chapters]
      .filter(chapter => (chapter.content || '').trim().length > 0)
      .sort((a, b) => b.number - a.number)[0];
    if (written) store.setActiveChapter(written.id);
    onOpenChange(false);
    emitAppCommand({ type: 'run-agent', agentId: 'entityExtractor' });
  };

  /** «Поправить план завершения» — вернуться к типу финала и плану. */
  const handleRefinalize = () => {
    setStep('mode');
  };

  /** Отметка завершённости: гейт для саммари произведения и продолжения цикла. */
  const handleMarkCompleted = () => {
    const current = useBookStore.getState().currentBook;
    if (!current) return;
    useBookStore.getState().markBookCompleted(current.id);
    showSuccess('Книга отмечена завершённой');
  };

  const handleClearCompleted = () => {
    const current = useBookStore.getState().currentBook;
    if (!current) return;
    useBookStore.getState().clearBookCompleted(current.id);
    showSuccess('Отметка завершённости снята');
  };

  const handleClose = (next: boolean) => {
    if (next) {
      onOpenChange(true);
      return;
    }
    // Закрытие по Esc/клику мимо не должно молча решать «продолжить без плана
    // финала»: прогон ждёт именно этого решения.
    if (fromContinuous && !applied) {
      void askConfirm({
        title: 'Продолжить без плана финала?',
        description:
          'Прогон ждёт решения по финалу. «Продолжить» пойдёт дальше без плана, «Остаться» вернёт в диалог.',
        confirmLabel: 'Продолжить',
        cancelLabel: 'Остаться',
        danger: true,
      }).then(confirmed => {
        if (!confirmed) return;
        onOpenChange(false);
        onFinished(false);
      });
      return;
    }
    onOpenChange(false);
    onFinished(applied);
  };

  /**
   * Главы, которые план добавит сверх уже существующих: если такие есть и
   * диалог открыт прогоном, автор решает — дописать их здесь или остановиться.
   */
  const addedChapters = (() => {
    if (!plan || !book) return [] as number[];
    const existing = book.chapters.length;
    return plan.chapters
      .filter(chapter => chapter.number > existing)
      .map(chapter => chapter.number)
      .sort((a, b) => a - b);
  })();
  const addedLines = plan
    ? plan.chapters
        .filter(chapter => chapter.number > (book?.chapters.length ?? 0))
        .flatMap(chapter => chapter.closes || [])
    : [];

  const footer =
    step === 'mode' ? (
      <>
        <Button variant="outline" onClick={() => handleClose(false)} className="rounded-xl">
          Отмена
        </Button>
        <Button
          onClick={() => void handlePropose()}
          disabled={isBusy}
          className="gap-1.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
        >
          {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {channelExternal ? 'Составить план в чате' : 'Предложить план завершения'}
        </Button>
      </>
    ) : step === 'plan' ? (
      <>
        <Button
          variant="ghost"
          onClick={() => setStep('mode')}
          disabled={isBusy}
          data-testid="finale-plan-back"
          className="rounded-xl text-xs"
        >
          Назад
        </Button>
        {/* План добавил главы И прогон ждёт: второй вопрос уже не появится,
            поэтому спрашиваем здесь и сейчас — дописать в этом прогоне или нет. */}
        {fromContinuous && addedChapters.length > 0 ? (
          <>
            <div className="flex-1" />
            <Button
              variant="outline"
              onClick={() => handleApply(false)}
              disabled={!plan}
              data-testid="finale-apply-stop"
              className="rounded-xl"
            >
              Применить и остановиться
            </Button>
            <Button
              onClick={() => handleApply(true)}
              disabled={!plan}
              data-testid="finale-apply-continue"
              className="gap-1.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Применить и написать главы
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="outline"
              onClick={() => void handlePropose()}
              disabled={isBusy}
              className="gap-1.5 rounded-xl text-xs"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', isBusy && 'animate-spin')} />
              Обновить
            </Button>
            <div className="flex-1" />
            <Button
              onClick={() => handleApply()}
              disabled={!plan}
              data-testid="finale-apply"
              className="gap-1.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Применить план
            </Button>
          </>
        )}
      </>
    ) : undefined;

  return (
    <ModalShell
      open={open}
      onOpenChange={handleClose}
      size="2xl"
      icon={<Flag className="h-5 w-5" />}
      title="Финализация книги"
      description={
        step === 'audit'
          ? 'Аудит финала: индекс целостности, открытые линии и риски'
          : fromContinuous
            ? `${
                pendingChapterNumber ? `Глава ${pendingChapterNumber} готова` : 'Пред-финальная глава готова'
              }: составьте план завершения — финальная глава закроет линии`
            : 'Контроль «план ↔ факт»: тип финала и план завершения'
      }
      footer={footer}
    >
      {/* Канал ИИ-части: API или ручной чат. План и аудит собираются одним
          билдером, поэтому переключение не меняет текст задания. Стоит и на
          шаге режима: от канала зависит подпись главной кнопки («Составить план
          в чате»), и автор должен видеть причину до нажатия. */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 px-3 py-2 dark:border-zinc-800">
          <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Канал ИИ-части
          </span>
          <SegmentedControl
            value={channel}
            onChange={handleChannelChange}
            ariaLabel="Канал ИИ-части финала"
            size="sm"
            testId="finale-channel"
            options={[
              { id: 'api', label: 'API' },
              { id: 'external', label: 'Внешний чат' },
            ]}
          />
      </div>

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-2xl border border-danger/25 bg-danger/10 p-3 text-xs text-danger dark:border-danger/30 dark:bg-danger/15 dark:text-danger">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {/* Шаг «Режим» */}
      {step === 'mode' && (
        <FinaleModeStep
          mode={mode}
          onModeChange={setMode}
          maxOpenThreads={maxOpenThreads}
          onMaxOpenThreadsChange={setMaxOpenThreads}
          autoFinalize={autoFinalize}
          onAutoFinalizeChange={setAutoFinalize}
          llmAvailable={Boolean(llmAvailable)}
          channelExternal={Boolean(channelExternal)}
        />
      )}

      {/* Шаг «План» — компактно и только с решениями. */}
      {step === 'plan' && plan && (
        <>
          {fromContinuous && addedChapters.length > 0 && (
            <div
              data-testid="finale-continue-question"
              className="mb-3 rounded-2xl border border-warning/30 bg-warning/10 p-3 text-2xs leading-relaxed text-warning dark:border-warning/35 dark:bg-warning/15 dark:text-warning"
            >
              <span className="font-semibold">
                План добавил{' '}
                {addedChapters.length === 1
                  ? `главу ${addedChapters[0]}`
                  : `главы ${addedChapters.slice(0, -1).join(', ')} и ${
                      addedChapters[addedChapters.length - 1]
                    }`}
              </span>
              {addedLines.length > 0 ? ` (закрывают линии ${addedLines.map(n => `«${n}»`).join(' и ')}).` : '.'}{' '}
              Написать их в этом прогоне или остановиться и дописать вручную?
            </div>
          )}

          <FinalePlanStep
            plan={plan}
            mode={mode}
            maxOpenThreads={maxOpenThreads}
            applyMode={applyMode}
            onApplyModeChange={setApplyMode}
            shrink={shrink}
            onShrinkChange={setShrink}
            targetCount={planTargetCount}
            written={distance?.written ?? 0}
            targetChapterCount={distance?.target ?? 0}
            basis={completenessBasis}
            onRetry={() => void handlePropose()}
            onComposeInChat={() => {
              const currentBook = useBookStore.getState().currentBook;
              if (currentBook) openPlanTask(currentBook, seriesContextOf(currentBook));
            }}
            retryDisabled={isBusy}
          />
        </>
      )}

      {/* Шаг «Аудит» — отдельный вход из меню, не продолжение плана. */}
      {step === 'audit' && (
        <div className="space-y-3">
          {!finaleWritten && distance && (
            <div
              data-testid="finale-audit-pending"
              className="rounded-2xl border border-info/25 bg-info/10 p-3 text-2xs leading-relaxed text-info dark:border-info/30 dark:bg-info/15 dark:text-info"
            >
              <span className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  ИИ-аудит включится после последней главы. Сейчас контроль движения к финалу:
                  написано {distance.written} из {distance.target} {chaptersGenitive(distance.target)}, до финала осталось{' '}
                  {countLabel(distance.remaining, ['глава', 'главы', 'глав'])}.
                </span>
              </span>
            </div>
          )}
          {isBusy && !audit ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-zinc-200 p-8 text-xs text-muted-foreground dark:border-zinc-800">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              Проверяю финал…
            </div>
          ) : audit ? (
            <FinaleAuditPanel
              result={audit}
              mode={mode}
              // Внешний канал — не «недоступно»: ИИ-часть выполняется в чате.
              llmUnavailable={!llmAvailable && channel !== 'external'}
              busy={isBusy}
              onMarkHooked={handleMarkHooked}
              onRunWorldStage={handleRunWorldStage}
              onReaudit={() => void runAudit()}
              onRefinalize={handleRefinalize}
              onClose={() => handleClose(false)}
              completedAt={completedAt}
              onMarkCompleted={handleMarkCompleted}
              onClearCompleted={handleClearCompleted}
              finaleWritten={finaleWritten}
            />
          ) : (
            <div className="rounded-2xl bg-zinc-50 p-6 text-center text-xs text-muted-foreground dark:bg-zinc-800/40">
              Отчёт аудита ещё не получен.
              <div className="mt-3">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void runAudit()}
                  className="gap-1.5 rounded-xl text-xs"
                >
                  <Wand2 className="h-3.5 w-3.5 text-primary" />
                  Проверить финал
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {planChatTask && (
        <MetaChatDialog
          open
          onClose={closePlanTask}
          task={planChatTask}
          testId="finale-chat-dialog"
          successMessage="План завершения из чата применён"
          onApply={applyPlan}
        />
      )}

      {auditChatTask && (
        <MetaChatDialog
          open
          onClose={closeAuditTask}
          task={auditChatTask}
          testId="finale-audit-chat-dialog"
          successMessage="Аудит финала из чата применён"
          onApply={applyAudit}
        />
      )}
    </ModalShell>
  );
};
