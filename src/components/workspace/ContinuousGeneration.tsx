import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Book,
  BookGenerationConfig,
  DEFAULT_GENERATION_CHANNEL,
  GenerationChannel,
} from '../../types/book';
import { DEFAULT_GENERATION_CONFIG } from './generationDefaults';
import type { GenerationMode } from '../../hooks/continuousRunMode';
import { useAgentConfigs } from '../../stores/useAgentConfigs';
import { resolveRunStages } from '../../utils/pipelineResolve';
import { validateContinuousPipeline } from '../../utils/pipelineValidation';
import { getSessionChannel } from '../../utils/launchChannel';
import { resolveChapterWordRange } from '../../utils/chapterVolume';
import { Button } from '../ui/button';
import { ModalShell } from '../ui/modal-shell';
import { ChapterOverrunDialog } from './ChapterOverrunDialog';
import { ChapterReplanDialog } from './ChapterReplanDialog';
import { GenerationIdeasOption } from './GenerationIdeasOption';
import { GenerationSkipRevisionOption } from './GenerationSkipRevisionOption';
import { GenerationCritiqueOption } from './GenerationCritiqueOption';
import { GenerationPlanPauseOption } from './GenerationPlanPauseOption';
import { GenerationDialogWhat } from './generation/GenerationDialogWhat';
import { GenerationDialogHow } from './generation/GenerationDialogHow';
import { GenerationDialogAsk } from './generation/GenerationDialogAsk';
import { GenerationDialogSummary } from './generation/GenerationDialogSummary';
import { assessFinaleDistance, resolveRunPlan } from '../../utils/finaleControl';
import {
  chaptersReplannedBy,
  resolveFrontierChapterNumber,
} from '../../hooks/continuousStartPlan';
import { estimateRunTokens } from '../../utils/runEstimate';
import { Play, Sparkles } from 'lucide-react';
import { ALL_STEPS, CHANNEL_OPTIONS } from './generationChannelOptions';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { readBookSpend } from '../../utils/bookSpend';
import { readTokenBudget } from '../../utils/bookBudget';
import {
  getRunPrefs,
  getSkipRevisionWhenClean,
  setRunPref,
  setSkipRevisionWhenClean as setSkipRevisionWhenCleanPref,
} from '../../utils/uiPrefs';

/** Что диалог отдаёт наверх: конфиг книги + размер прогона (и расширение цели). */
export interface GenerationStartPayload {
  config: BookGenerationConfig;
  /** Какие этапы пайплайна выполнять в этом прогоне (их id). */
  stageIds: string[];
  /** Сколько глав сгенерировать — размер прогона, а не цель книги. */
  chaptersToGenerate: number;
  /** С какой главы начнётся прогон: по умолчанию — первая глава без текста. */
  startNumber: number;
  /** Новая цель книги, если пользователь подтвердил расширение (иначе `null`). */
  extendTargetTo: number | null;
  /**
   * «Передавать все идеи в работу»: прогон не спрашивает про идеи глав, а сразу
   * передаёт все. Действует только на этот прогон — в книгу не пишется.
   */
  passAllIdeas: boolean;
  /**
   * «Пропускать ревизию, если замечаний нет»: экономия токенов по решению
   * автора. Без галочки ревизия выполняется всегда.
   */
  skipRevisionWhenClean: boolean;
  /** Указание на этот прогон: сессионное, в книгу не пишется. */
  runDirective?: string;
  /** Жёсткий лимит токенов этого прогона; `null` — без лимита. */
  stopTokens: number | null;
}

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config?: BookGenerationConfig;
  /** Книга: из неё считаются написанные главы, цель и остаток до финала. */
  book: Book | null;
  hasKey: boolean;
  /** Канал прогона из сегмента «API / Чат»; режим глав выбирается в диалоге. */
  defaultChannel?: 'api' | 'external';
  onStart: (payload: GenerationStartPayload) => void;
  onSaveConfig: (config: BookGenerationConfig) => void;
}

/**
 * Диалог шагов, размера прогона и пауз. Размер прогона ≠ цель книги: превышение
 * остатка до финала подтверждается (`ChapterOverrunDialog`), а пересборка плана
 * написанных глав — отдельным `ChapterReplanDialog`.
 *
 * Подтверждения идут строго последовательно — расширение цели → перезапись →
 * старт: две модалки одновременно не открываются, а стек не растёт.
 *
 * Сам диалог держит только состояние, сборку конфига и запуск; смысловые зоны
 * живут в `generation/*`: «Что писать», «Где спрашивать», «Как идти» и итоговая
 * строка.
 */
export const ContinuousGenerationDialog: React.FC<DialogProps> = ({
  open,
  onOpenChange,
  config,
  book,
  hasKey,
  defaultChannel,
  onStart,
  onSaveConfig,
}) => {
  // Этапы диалога — фактические этапы пайплайна книги, а не легаси-пятёрка:
  // у книги может быть свой пайплайн с другими id (редактура, бета-отзыв…).
  const runStages = useMemo(() => resolveRunStages(book), [book]);
  const agentConfigs = useAgentConfigs(book);
  // Ошибки конфигурации (несовместимый kind/формат, агент без текста) раньше
  // были только подсказкой в «Пайплайнах», а прогон стартовал и терял результат.
  // Теперь это гейт: запуск возможен после исправления, а не «на авось».
  // Непрерывный прогон дополнительно требует полноценного контура с текстом —
  // проверка «Плана» остаётся предупреждением для авторских и своих контуров.
  const validation = useMemo(
    () => validateContinuousPipeline(runStages, agentConfigs, book),
    [runStages, agentConfigs, book]
  );
  const blockingValidation = validation.errors > 0;
  const byBook = useApiStatsStore(state => state.byBook);
  const budgetStatus = readTokenBudget(book, readBookSpend(byBook, book?.id));
  const runStageIds = runStages.map(stage => stage.id);
  // Сброс полей диалога привязан к открытию и смене книги/конфига, а не к
  // каждому автосохранению или изменению бюджета: свежие значения читаем через ref.
  const bookRef = useRef(book);
  bookRef.current = book;
  const budgetStatusRef = useRef(budgetStatus);
  budgetStatusRef.current = budgetStatus;

  const [stageIds, setStageIds] = useState<string[]>(runStageIds);
  const [chaptersToGenerate, setChaptersToGenerate] = useState(
    DEFAULT_GENERATION_CONFIG.targetChapterCount
  );
  /**
   * Глава старта. Дефолт — первая глава без текста: прогон не переписывает уже
   * написанное. Поле показывается явно, иначе «сколько глав» читается как «с
   * какой главы» — и старый баг возвращается как привычка.
   */
  const [startNumber, setStartNumber] = useState(() => resolveFrontierChapterNumber(book));
  const [pauseBetweenChapters, setPauseBetweenChapters] = useState(true);
  // Флажок живёт только в диалоге: обещание «в этой генерации», не настройка книги.
  const [passAllIdeas, setPassAllIdeas] = useState(false);
  /**
   * Пропуск ревизии при пустых замечаниях. Привычка устройства (не книги):
   * запоминается через `uiPrefs`, чтобы автор не ставил галочку каждый прогон.
   */
  const [skipRevisionWhenClean, setSkipRevisionWhenClean] = useState(false);
  /**
   * Спрашивать замечания перед ревизией. Дефолт — из настроек (`pauseBeforeRevision`),
   * значение сохраняется в конфиг книги: это решение про книгу, а не одноразовое.
   */
  const [pauseBeforeRevision, setPauseBeforeRevision] = useState(true);
  /**
   * Пауза «план главы перед текстом». По умолчанию выключена: включённая, она
   * делает прогон пошаговым, а это осознанный выбор автора, не дефолт.
   */
  const [pauseBeforeProse, setPauseBeforeProse] = useState(false);
  const [mode, setMode] = useState<GenerationMode>('static');
  const [channel, setChannel] = useState<GenerationChannel>(DEFAULT_GENERATION_CHANNEL);
  /** Жёсткий лимит прогона — привычка устройства, как и мягкий порог. */
  const [stopTokens, setStopTokens] = useState<number | null>(null);
  /** Лимит пришёл из бюджета книги, а не из привычки устройства. */
  const stopFromBudgetRef = useRef(false);
  /** Указание на прогон: сессионное, в книгу не пишется. */
  const [runDirective, setRunDirective] = useState('');
  const [overrunOpen, setOverrunOpen] = useState(false);
  const [replanOpen, setReplanOpen] = useState(false);

  const distance = book ? assessFinaleDistance(book) : null;
  const frontier = resolveFrontierChapterNumber(book);
  const runPlan = book ? resolveRunPlan(book, { startNumber, chaptersToGenerate }) : null;

  useEffect(() => {
    if (!open) return;
    const currentBook = bookRef.current;
    const currentBudget = budgetStatusRef.current;
    const base = config || DEFAULT_GENERATION_CONFIG;
    // Стартуем с фактических этапов книги; внутри прогона их можно снять.
    setStageIds(resolveRunStages(currentBook).map(stage => stage.id));
    // Дефолт — до финала: пользователь открывает диалог с готовым размером прогона.
    const remaining = currentBook
      ? Math.max(1, assessFinaleDistance(currentBook).remaining)
      : Math.max(1, base.targetChapterCount);
    setChaptersToGenerate(remaining);
    // Старт — с первой главы без текста, а не с активной.
    setStartNumber(resolveFrontierChapterNumber(currentBook));
    setPauseBetweenChapters(base.pauseBetweenChapters);
    setPauseBeforeRevision(
      base.pauseBeforeRevision ?? useSettingsStore.getState().pauseBeforeRevision
    );
    setPauseBeforeProse(base.pauseBeforeProse === true);
    // Полный прогон не должен вставать на «Идеи → глава N»: автор уже выбрал
    // генерацию книги, а не пошаговый разбор идей. Один чекбокс можно снять.
    setPassAllIdeas(remaining > 1);
    setSkipRevisionWhenClean(getSkipRevisionWhenClean());
    // Режим — из книги: второго источника (пункта «Зависимая цепочка») нет.
    setMode(base.dependentMode ? 'dependent' : 'static');
    // Канал: явный сегмент рабочей зоны (`defaultChannel`) → сессия, если она
    // задана → книга. «Чат»/«API» в строке действий означает и прогон тоже; в
    // книгу этот выбор по-прежнему не пишется.
    const session = getSessionChannel();
    setChannel(
      defaultChannel ??
        (session !== 'pipeline' ? session : base.channel ?? DEFAULT_GENERATION_CHANNEL)
    );
    setStopTokens(getRunPrefs().stopTokens);
    stopFromBudgetRef.current = false;
    // Бюджет книги — жёсткая граница на этот прогон: остаток становится
    // лимитом остановки. Привычка устройства не перебивает решение книги.
    if (currentBudget.budget > 0 && currentBudget.remaining > 0) {
      setStopTokens(currentBudget.remaining);
      stopFromBudgetRef.current = true;
    }
    setRunDirective('');
    setOverrunOpen(false);
    setReplanOpen(false);
  }, [open, config, defaultChannel, book?.id]);

  const toggleStage = (stageId: string) => {
    setStageIds(prev =>
      prev.includes(stageId) ? prev.filter(id => id !== stageId) : [...prev, stageId]
    );
  };

  const checkedStages = useMemo(
    () => runStages.filter(stage => stageIds.includes(stage.id)),
    [runStages, stageIds]
  );
  // Легаси-список `generationConfig.steps` обслуживает книги без своего пайплайна.
  // Обновляем только этапы, участвующие в прогоне, — остальные значения (например,
  // этап, выключенный в пресете) оставляем как были.
  const savedSteps = config?.steps ?? DEFAULT_GENERATION_CONFIG.steps;
  const orderedSteps = ALL_STEPS.filter(
    step => stageIds.includes(step) || (!runStageIds.includes(step) && savedSteps.includes(step))
  );
  const activeChannel = CHANNEL_OPTIONS.find(option => option.id === channel) ?? CHANNEL_OPTIONS[0];
  const agentNameById = useMemo(() => {
    const names: Record<string, string> = {};
    for (const stage of runStages) {
      names[stage.agentId] = agentConfigs[stage.agentId]?.name || stage.agentId;
    }
    return names;
  }, [runStages, agentConfigs]);

  // Старт выбран ниже фронтира, то есть с главы, у которой уже есть текст:
  // прогон пересоберёт её план — это подсказка, а не ошибка (автор вправе так
  // сделать). Сравнение именно с фронтиром: «последняя написанная + 1» после
  // закрытия «дырок» врёт — старт с пустой главы 2 при написанной 3 не «ниже
  // последней написанной», он ровно на фронтире.
  const startsBeforeFrontier = startNumber < frontier;
  /**
   * Главы с текстом, у которых прогон заменит план. Текст не заменяется — этап
   * «Текст» такие главы пропускает, поэтому спрашиваем подтверждение только
   * когда план действительно пересобирается, то есть выбран этап «План»:
   * прогон «только текст» по готовой главе ничего не теряет и не тормозит.
   */
  const hasPlanStage = checkedStages.some(stage => stage.kind === 'plan');
  const replanned = hasPlanStage
    ? chaptersReplannedBy(book, startNumber, chaptersToGenerate)
    : [];

  /**
   * Оценка объёма прогона в токенах. Считается тем же `estimateChapterTokens`,
   * что и разбивка по этапам в мастере настройки, — новых формул нет.
   */
  const estimate = useMemo(() => {
    if (!book) return null;
    return estimateRunTokens(
      checkedStages,
      book,
      resolveChapterWordRange(book),
      chaptersToGenerate,
      hasKey,
      channel
    );
  }, [book, checkedStages, chaptersToGenerate, hasKey, channel]);

  const buildConfig = (): BookGenerationConfig => ({
    // Конфиг книги не заменяем целиком: пайплайн и объём главы, выбранные в
    // других местах, не должны теряться при запуске прогона.
    ...(config || {}),
    steps: orderedSteps,
    // Цель книги не трогаем: она приходит из `generationConfig` (или из числа
    // глав книги), а размер прогона живёт отдельно — в `chaptersToGenerate`.
    targetChapterCount: Math.max(
      1,
      Math.min(
        100,
        Math.floor(
          config?.targetChapterCount ??
            distance?.target ??
            DEFAULT_GENERATION_CONFIG.targetChapterCount
        )
      )
    ),
    pauseBetweenChapters,
    pauseBeforeRevision,
    pauseBeforeProse,
    dependentMode: mode === 'dependent',
    channel,
  });

  const launch = (extendTargetTo: number | null) => {
    const next = buildConfig();
    onSaveConfig(next);
    // Лимит и указание — сессия, а не книга: привычка устройства и один прогон.
    // Бюджет книги не пишем в привычку: иначе остаток одной книги стал бы
    // лимитом по умолчанию для всех.
    if (!stopFromBudgetRef.current) {
      setRunPref('stopTokens', stopTokens);
    }
    onStart({
      config: next,
      stageIds: checkedStages.map(stage => stage.id),
      chaptersToGenerate: Math.max(1, Math.floor(chaptersToGenerate) || 1),
      startNumber: Math.max(1, Math.floor(startNumber) || 1),
      extendTargetTo,
      passAllIdeas,
      skipRevisionWhenClean,
      runDirective: runDirective.trim() || undefined,
      stopTokens,
    });
    onOpenChange(false);
  };

  /**
   * Порядок подтверждений строго последовательный: расширение цели → пересборка
   * плана написанных глав → старт. Одновременно открыта ровно одна модалка.
   */
  const handleStart = (extendTargetTo: number | null = null) => {
    if (runPlan?.overrun && extendTargetTo === null) {
      setOverrunOpen(true);
      return;
    }
    if (replanned.length > 0) {
      setReplanOpen(true);
      return;
    }
    launch(extendTargetTo);
  };

  return (
    <>
      <ModalShell
        open={open}
        onOpenChange={onOpenChange}
        size="xl"
        icon={<Sparkles className="h-5 w-5" />}
        title="Непрерывная генерация книги"
        description="Что писать, как идти и где спрашивать — три зоны вместо двенадцати блоков подряд"
        footer={
          <>
            <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-xl">
              Отмена
            </Button>
            <Button
              onClick={() => handleStart()}
              disabled={checkedStages.length === 0 || blockingValidation}
              title={
                blockingValidation
                  ? 'Исправьте ошибки пайплайна: иначе результат этапа потеряется'
                  : undefined
              }
              className="h-9 gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
            >
              <Play className="h-3.5 w-3.5" />
              Запустить
            </Button>
          </>
        }
      >
        <div className="my-2 space-y-5">
          <GenerationDialogWhat
            distance={distance}
            startChapterNumber={startNumber}
            frontierChapterNumber={frontier}
            startsBeforeFrontier={startsBeforeFrontier}
            replannedNumbers={replanned.map(item => item.number)}
            mode={mode}
            onModeChange={setMode}
            startNumber={startNumber}
            onStartNumberChange={value => setStartNumber(Math.max(1, Math.min(1000, value)))}
            chaptersToGenerate={chaptersToGenerate}
            onChaptersToGenerateChange={value =>
              setChaptersToGenerate(Math.max(1, Math.min(100, value)))
            }
            stageIds={stageIds}
            runStages={runStages}
            agentNameById={agentNameById}
            onToggleStage={toggleStage}
            orderPrefix={activeChannel.orderPrefix}
            overrun={
              runPlan?.overrun && runPlan.extendTargetTo !== null
                ? { requested: runPlan.requested, extendTargetTo: runPlan.extendTargetTo }
                : null
            }
          />

          <GenerationDialogAsk>
            {/* «Все идеи в работу» выше паузы между главами: обе настройки про то,
                как прогон идёт по главам, и порядок закреплён e2e. */}
            <GenerationIdeasOption checked={passAllIdeas} onCheckedChange={setPassAllIdeas} />
            {stageIds.includes('revision') && (
              <GenerationCritiqueOption
                checked={pauseBeforeRevision}
                onCheckedChange={setPauseBeforeRevision}
              />
            )}
            {stageIds.includes('plan') && (
              <GenerationPlanPauseOption
                checked={pauseBeforeProse}
                onCheckedChange={setPauseBeforeProse}
              />
            )}
            {stageIds.includes('revision') && (
              <GenerationSkipRevisionOption
                checked={skipRevisionWhenClean}
                onCheckedChange={next => {
                  setSkipRevisionWhenClean(next);
                  // Привычка устройства: следующий диалог откроется с тем же выбором.
                  setSkipRevisionWhenCleanPref(next);
                }}
              />
            )}
          </GenerationDialogAsk>

          <GenerationDialogHow
            channel={channel}
            onChannelChange={setChannel}
            pauseBetweenChapters={pauseBetweenChapters}
            onPauseBetweenChaptersChange={setPauseBetweenChapters}
            stopTokens={stopTokens}
            onStopTokensChange={value => {
              stopFromBudgetRef.current = false;
              setStopTokens(value);
            }}
            warnTokens={getRunPrefs().warnTokens}
            directive={runDirective}
            onDirectiveChange={setRunDirective}
          />

          {blockingValidation && (
            <div
              data-testid="generation-validation-block"
              className="rounded-xl border border-danger/25 bg-danger/10 p-2.5 text-2xs leading-snug text-danger dark:border-danger/30 dark:bg-danger/15"
            >
              <p className="font-semibold">Пайплайн не готов к запуску</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {validation.issues
                  .filter(issue => issue.severity === 'error')
                  .slice(0, 3)
                  .map(issue => (
                    <li key={`${issue.code}-${issue.stageId ?? 'pipeline'}`}>{issue.message}</li>
                  ))}
              </ul>
              <p className="mt-1 opacity-80">Исправьте это в «Детали → Пайплайны».</p>
            </div>
          )}

          <GenerationDialogSummary
            startNumber={startNumber}
            chaptersToGenerate={chaptersToGenerate}
            replanned={replanned.length}
            estimate={estimate}
            channel={channel}
            missingKey={!hasKey}
          />
        </div>
      </ModalShell>

      {/* Превышение остатка до финала: цель книги сдвигается только по подтверждению. */}
      {runPlan?.overrun && runPlan.extendTargetTo !== null && (
        <ChapterOverrunDialog
          open={overrunOpen}
          onOpenChange={setOverrunOpen}
          remaining={runPlan.remaining}
          requested={runPlan.requested}
          target={runPlan.target}
          extendTargetTo={runPlan.extendTargetTo}
          replanned={replanned.length}
          onConfirm={() => {
            setOverrunOpen(false);
            handleStart(runPlan.extendTargetTo);
          }}
        />
      )}

      {/* Пересборка плана написанных глав: подтверждение после расширения цели. */}
      <ChapterReplanDialog
        open={replanOpen}
        onOpenChange={setReplanOpen}
        chapters={replanned}
        onConfirm={() => {
          setReplanOpen(false);
          launch(runPlan?.overrun ? runPlan.extendTargetTo : null);
        }}
      />
    </>
  );
};
