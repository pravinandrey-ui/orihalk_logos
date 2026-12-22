/**
 * Прогон одной главы: этапы пайплайна (план → проза → мир → анализ → ревизия),
 * паузы автора, проверка канона и сборка паспорта главы.
 *
 * Вынесено из `useContinuousGeneration`, чтобы хук отвечал за сессию прогона
 * (старт, цикл глав, паузы между главами), а правила одной главы жили в своём
 * модуле. Контекст передаётся фабрикой вызовов: прогон читает актуальные refs
 * и действия стора в момент этапа, а не снимок на старте.
 */
import { useBookStore } from '../stores/useBookStore';
import { useRunStore, pushRunEvent } from '../stores/useRunStore';
import { useApiStatsStore } from '../stores/useApiStatsStore';
import type { GenerationChannel } from '../types/book';
import type { GenerationMode } from './continuousRunMode';
import type { PipelineStage } from '../types/pipeline';
import { hasActiveApiKey, stageChannelForRun } from '../utils/pipelineResolve';
import { launchMetaChannel } from '../utils/launchChannel';
import { resolveCallRoute, resolveStageModelRoute } from '../utils/stageModelRouting';
import { resolveTokenSaving } from '../utils/tokenSaving';
import {
  analysisStagesInApi,
  runChapterPlanner,
  runStage,
  type StageOutput,
  type StageRunOptions,
  type StageRunResult,
} from '../agents/runner';
import { hasStageRoute } from '../agents/runner/stageRunner';
import { reportError } from '../utils/errorReporter';
import { emptyResponseMessage, stageKindMismatchMessage } from '../data/errorMessages';
import type { AnalysisResult } from '../utils/revisionBrief';
import {
  analysisPayloadPatchFromResults,
  analysisResultsFromPayload,
} from '../utils/chapterAnalysisPayload';
import { runAnalysisFork } from './continuousAnalysisFork';
import { pickWorldStage } from '../utils/pipelineRunGuards';
import { runRevisionStage } from './continuousRevisionStage';
import { isAbortError } from './continuousBibleGuard';
import { isWorldDiffStale, WORLD_TEXT_CHANGED_MESSAGE } from './continuousWorldGuard';
import { errorMessage } from '../utils/jsonValue';
import { countDiffItems } from '../types/revision';
import type { ExtractedEntityDiff } from '../types/agent';
import { filterPrematureResolutions } from '../utils/chapterContract';
import { checkCanon } from '../utils/canonGate';
import { evaluatePlanGate } from '../utils/planGate';
import { scoreChapter } from '../utils/storyRubric';
import { seriesContextFromMeta } from '../types/series';
import { buildProseQualityReport } from '../utils/proseQuality';
import { countWords } from '../utils/words';
import { resolveChapterWordRange } from '../utils/chapterVolume';
import { recordStageCompletion, recordStageRunMeta } from '../utils/runTelemetry';
import { buildStageRunMeta } from '../utils/analyticsProvenance';
import { askPlanBeforeProse } from './continuousPlanPause';
import { collectChapterMetaInRun } from './continuousChapterMetaPause';
import { applyWorldPassport, metaAfterProseEnabled } from '../components/workspace/chapterMetaRun';
import {
  markChapterDone,
  markStageActive,
  markStageFinished,
  stageFinishStatus,
} from './continuousRunTimeline';
import { stepProgress } from './continuousProgressStep';
import {
  type ChapterMetaChoice,
  type CritiqueChoice,
  type PendingChapterMeta,
  type PendingCritique,
  type PendingExternalStage,
  type PendingPlan,
  type PlanChoice,
} from './continuousPauses';
import { maybePauseForCritique } from './continuousCritiquePause';
import type { createRequestQualityGate } from './continuousQualityGate';
import { isStageDone } from '../utils/stageStatus';
import type { RejectedDiffRecord, RevisionBrief } from '../types/revision';
import { useSettingsStore } from '../stores/useSettingsStore';
import { countLabel } from '../utils/pluralize';
import type { TextProposalState } from '../components/workspace/workspaceTypes';

type RunState = ReturnType<typeof useRunStore.getState>;

export interface ChapterRunContext {
  stopRef: { current: boolean };
  timelineRef: { current: RunState['timeline'] };
  startedAtRef: { readonly current: number };
  planAskedRef: { current: Set<number> };
  passAllCritiqueRef: { current: boolean };
  skipRevisionWhenCleanRef: { current: boolean };
  metaApiForRunRef: { current: boolean };
  onRevisionProposalRef: { current: ((proposal: TextProposalState) => void) | undefined };
  qualityGate: ReturnType<typeof createRequestQualityGate>;
  pauseForExternal: (
    stage: PipelineStage,
    chapterNumber: number,
    reason?: PendingExternalStage['reason'],
    critiqueSummary?: string
  ) => Promise<void>;
  pauseForCritique: (pending: PendingCritique) => Promise<CritiqueChoice | null>;
  setProgress: RunState['setProgress'];
  setChapterInsights: RunState['setChapterInsights'];
  setStatusMessage: RunState['setStatusMessage'];
  setPendingPlan: (info: PendingPlan | null) => void;
  waitForPlan: () => Promise<PlanChoice | null>;
  setPendingChapterMeta: (info: PendingChapterMeta | null) => void;
  waitForChapterMeta: () => Promise<ChapterMetaChoice | null>;
}

/** «Тонкий план — не ошибка, но сигнал»: предупреждение в журнал прогона. */
function notifyThinPlan(plan: string, chapterNumber: number): void {
  const text = (plan || '').trim();
  if (text.length === 0 || text.length >= 220) return;
  pushRunEvent({
    kind: 'warning',
    text: `План главы ${chapterNumber} короче 220 символов — проверьте цель, поворот, цену и «что нельзя разрешать». · глава ${chapterNumber}`,
    chapterNumber,
  });
}

function notifyRejectedQuotes(rejected: RejectedDiffRecord[]): void {
  if (!rejected || rejected.length === 0) return;
  const names = Array.from(new Set(rejected.map(item => item.name).filter(Boolean))).slice(0, 5);
  const suffix = names.length > 0 ? `: ${names.map(name => `«${name}»`).join(', ')}` : '';
  pushRunEvent({
    kind: 'warning',
    text: `Мир: ${countLabel(rejected.length, [
      'запись не применена',
      'записи не применены',
      'записей не применены',
    ])} — нет цитаты в тексте главы${suffix}. Проверьте текст и запустите «Мир» ещё раз.`,
  });
}

export async function runChapterInRun(
  ctx: ChapterRunContext,
  chapterNumber: number,
  stages: PipelineStage[],
  mode: GenerationMode,
  initialCarry: string,
  runChannel: GenerationChannel,
  runBookId: string
): Promise<{ stopped: boolean; carry: string }> {
  const {
    stopRef,
    timelineRef,
    startedAtRef,
    planAskedRef,
    passAllCritiqueRef,
    skipRevisionWhenCleanRef,
    metaApiForRunRef,
    onRevisionProposalRef,
    qualityGate,
    pauseForExternal,
    pauseForCritique,
    setProgress,
    setChapterInsights,
    setStatusMessage,
    setPendingPlan,
    waitForPlan,
    setPendingChapterMeta,
    waitForChapterMeta,
  } = ctx;

    const append = useApiStatsStore.getState().appendStreamChunk;
    const setStep = (stage: PipelineStage) => {
      timelineRef.current = markStageActive(timelineRef.current, chapterNumber, stage.id);
      setProgress(prev =>
        stepProgress(prev, {
          chapterNumber,
          stage,
          stepIndex: stages.findIndex(item => item.id === stage.id) + 1,
          stepTotal: stages.length,
          timeline: timelineRef.current,
          channel: runChannel,
          startedAt: startedAtRef.current,
        })
      );
    };
    /**
     * Книга **в момент вызова**, а не снимок на старте этапа.
     *
     * Каждый этап пишет в книгу (план → текст → мир) и меняет объект: снимок
     * означал, что «Текст» уходил в модель с планом, которого в его копии ещё
     * не было, а «Мир» — с пустым текстом. Поэтому цикл читает книгу перед
     * каждым этапом; проверка «нет книги» — при первом чтении.
     *
     * Чужую книгу не отдаём: смена открытой книги останавливает прогон, иначе
     * следующий этап записал бы результат в неё.
     */
    const readBook = () => {
      const current = useBookStore.getState().currentBook;
      return current?.id === runBookId ? current : null;
    };
    // Глава адресуется id, а не номером: пока модель работает, автор может
    // переставить главы, и запись по номеру ушла бы в чужой текст. Номер остаётся
    // только для подписей и `chapterNumber`-полей провенанса.
    const initialBook = readBook();
    const initialChapter = initialBook?.chapters.find(ch => ch.number === chapterNumber);
    if (!initialBook || !initialChapter) return { stopped: true, carry: initialCarry };
    const chapterId = initialChapter.id;
    const getChapter = () => readBook()?.chapters.find(ch => ch.id === chapterId);

    /**
     * Не даёт «Миру» закрыть линию раньше назначенной главы.
     *
     * Текст может пытаться закрыть арку сам, но канон не должен это
     * подтверждать: иначе следующие главы увидят «resolved» и потеряют
     * напряжение. Блокируем только закрытие; `in_progress` и заметки проходят.
     */
    const guardWorldDiff = (number: number, diff: ExtractedEntityDiff) => {
      const currentBook = readBook();
      if (!currentBook) return { diff, blocked: [] as string[] };
      const series = currentBook.seriesId
        ? seriesContextFromMeta(useBookStore.getState().bookList, currentBook.seriesId, currentBook.id)
        : null;
      const guarded = filterPrematureResolutions(currentBook, number, diff, series?.isFinalVolume === false);
      if (guarded.blocked.length > 0) {
        pushRunEvent({
          kind: 'warning',
          text: `Мир: закрытие линий отложено до назначенной главы — ${guarded.blocked
            .map(name => `«${name}»`)
            .join(', ')} · глава ${number}`,
          chapterNumber: number,
        });
      }
      return guarded;
    };

    /**
     * Канал «API» выбран явно, но ключ не настроен: этапы деградируют во внешний
     * чат (как `auto` без ключа), а причина паузы помечается `no-key` — UI
     * покажет предупреждение вместо нейтрального «этап во внешнем чате».
     */
    // Ключ проверяем по маршруту **этапа**: у него может быть своя модель,
    // тогда отсутствие глобального ключа не повод уходить в чат.
    const noKeyForRun = (stage?: PipelineStage): boolean =>
      runChannel === 'api' && (stage ? !hasStageRoute(stage) : !hasActiveApiKey());

    /** true — этап выполняется во внешнем чате в рамках этого прогона. */
    const isExternalForRun = (stage: PipelineStage): boolean =>
      stageChannelForRun(stage, runChannel) === 'external' || noKeyForRun(stage);

    /**
     * Ждёт ручного выполнения этапа: показывает активный этап в прогрессе, ставит
     * прогон на паузу и возвращает `true`, если за время ожидания его остановили
     * (тогда вызывающая ветка обязана вернуть `stopped`).
     */
    const waitForManualStage = async (
      stage: PipelineStage,
      reason: PendingExternalStage['reason'] = noKeyForRun() ? 'no-key' : 'manual',
      critiqueSummary?: string
    ): Promise<boolean> => {
      setStep(stage);
      await pauseForExternal(stage, chapterNumber, reason, critiqueSummary);
      return stopRef.current;
    };

    /**
     * Этапы, которые сами сообщили «не выполнялся» (обе проверки непрерывности
     * выключены). Набор заполняет `runStageDirect` — единственный шов, через
     * который идут и форк, и последовательный путь; по нему же закрывается чипс.
     */
    const skippedStages = new Set<string>();
    /**
     * Этапы, которые упали. Нужны таймлайну: сбой анализа не должен выглядеть
     * как «Готово» только потому, что текст главы существует.
     */
    const failedStages = new Set<string>();
    /**
     * Этапы, уже закрытые до текущей попытки (в т.ч. до остановки/ошибки):
     * повторный запуск не тратит на них вызовы и показывает их «Готово».
     */
    const precompletedStages = new Set<string>();

    /**
     * Прямой прогон этапа через API — **без пауз**.
     *
     * Отдельный шов нужен форку: пауза внутри `Promise.all` подвешивает группу
     * (остальные этапы уже ответили, а группа висит и ждёт автора). Поэтому форк
     * получает результат как есть, а `needsExternal` обрабатывает вызывающий —
     * обычной последовательной паузой.
     *
     * Провенанс пишется **здесь**, у каждого выполненного этапа: иначе форк
     * терял его целиком (`chapterInsights` показывал модели, а `stageRuns` —
     * пусто), а последовательный путь дублировал бы запись. Отметка шага едет
     * тем же швом (`recordStageCompletion`), чтобы «прогон записан» и «шаг
     * закрыт» не разъезжались.
     *
     * Книга читается в момент вызова: предыдущий этап уже мог её изменить.
     */
    const runStageDirect = async (
      stage: PipelineStage,
      withTokens = false,
      opts: StageRunOptions = {}
    ): Promise<StageRunResult<StageOutput>> => {
      const currentBook = readBook();
      if (!currentBook) throw new Error('Книга закрыта во время прогона.');
      // Версию текста фиксируем **до** запроса: ответ относится к этому тексту,
      // даже если автор правил главу, пока модель думала.
      const targetChapter = getChapter();
      const result = await runStage(
        currentBook,
        chapterNumber,
        stage,
        withTokens ? append : undefined,
        runChannel,
        // Указание на прогон — опцией, а не глобалом: ручной запуск этапа вне
        // прогона не должен получить чужое указание.
        {
          ...opts,
          runDirective: opts.runDirective ?? useRunStore.getState().runDirective ?? undefined,
        }
      );
      // Тип результата — контракт этапа, а не пожелание: несовпадение
      // гарантированно теряет ответ (пустая глава и «Готово» вместо ошибки).
      if (result.status === 'done' && result.result.kind !== stage.kind) {
        const error = new Error(
          stageKindMismatchMessage(stage.label, stage.kind, result.result.kind)
        );
        reportError(error, 'stage:kind-mismatch');
        throw error;
      }
      // Провенанс — до записи текста: промоушен `pendingRun` сверяет версии текста.
      if (result.status === 'done') {
        // Этап, который не выполнялся (выключены проверки непрерывности), не
        // оставляет провенанса и отметки шага: «Готово» означало бы, что проверка
        // прошла. Факт «пропуск» знает цикл — он и закрывает чипс.
        if (result.result.kind === 'analysis' && result.result.skipped) {
          skippedStages.add(stage.id);
        } else {
          recordStageCompletion(
            targetChapter?.id,
            stage,
            result.meta,
            'api',
            targetChapter?.contentUpdatedAt,
            // Ревизия пишет текст после ответа: отметку ставит вызывающий,
            // иначе её timestamp окажется раньше нового `contentUpdatedAt`.
            { markStage: stage.kind !== 'revision' }
          );
        }
      }
      return result;
    };

    /**
     * Прогон этапа через API с разбором `StageRunResult`: `null` — этап ждёт
     * ручного применения во внешнем чате (headless его не выполнить).
     *
     * Провенанс и отметку шага пишет `runStageDirect` — тот же шов, через
     * который идёт форк: второй записи здесь нет.
     */
    const runStageHere = async (
      stage: PipelineStage,
      withTokens = false,
      opts: StageRunOptions = {}
    ): Promise<StageOutput | null> => {
      if (isExternalForRun(stage)) {
        await waitForManualStage(stage, undefined, opts.critiqueSummary);
        return null;
      }
      try {
        const result = await runStageDirect(stage, withTokens, opts);
        if (result.status === 'needsExternal') {
          // Режим `auto` упёрся в лимит API, а режим `api` — в отсутствие ключа:
          // этап тоже уходит во внешний чат (resumable), причина — из результата,
          // а не угаданная по каналу прогона.
          await waitForManualStage(stage, result.reason, opts.critiqueSummary);
          return null;
        }
        return result.result;
      } catch (error) {
        // Сбой этапа не должен оставлять таймлайн в «идёт»: автор увидит
        // конкретную ячейку failed и событие журнала, даже если прогон
        // останавливается (продолжение — отдельное решение, не тихий пропуск).
        if (!isAbortError(errorMessage(error, ''))) {
          failedStages.add(stage.id);
          timelineRef.current = markStageFinished(
            timelineRef.current,
            chapterNumber,
            stage.id,
            'failed'
          );
          pushRunEvent({
            kind: 'error',
            text: `Этап «${stage.label}» не выполнен: ${errorMessage(error, 'ошибка')}`,
            chapterNumber,
          });
        }
        throw error;
      }
    };

    // Текст главы уже был до этой попытки: прозу не переписываем. Незавершённые
    // же Критика/Ревизия/Мир выполняются по состоянию этапов, а не по факту
    // наличия текста (иначе остановка после прозы навсегда пропускала ревизию).
    const hadContentAtStart = !!getChapter()?.content?.trim();

    let carry = initialCarry;
    // «Паспорт правок» копится по всем analysis-этапам: раньше в ревизию уходил
    // только последний результат, и бета-читатель «съедал» замечания Критика.
    // Уже выполненные этапы после перезагрузки восстанавливаются из payload:
    // повторный запуск не платит за них второй раз, а ревизия видит их замечания.
    const savedAnalysis = analysisResultsFromPayload(initialChapter.analysisPayload);
    const analysisResults: AnalysisResult[] = [...savedAnalysis];
    /**
     * Опубликовать замечания главы, не потеряв результаты внешнего чата:
     * `chapterInsights` — общий канал и для API, и для ручных analysis-этапов.
     */
    const publishInsights = (results: AnalysisResult[]) => {
      const stored = useRunStore.getState().chapterInsights;
      const merged = [...results];
      if (stored?.chapterNumber === chapterNumber) {
        for (const item of stored.results) {
          if (
            !merged.some(
              existing => existing.agentId === item.agentId && existing.text === item.text
            )
          ) {
            merged.push(item);
          }
        }
      }
      if (merged.length > 0) setChapterInsights({ chapterNumber, results: merged });
    };
    /**
     * Сохранить ответы analysis-этапов в главу: после перезагрузки сессии
     * ревизия соберёт из них тот же паспорт правок. Свои агенты в payload не
     * входят — там только три известных поля.
     */
    const persistAnalysisPayload = (
      chapterId: string,
      results: AnalysisResult[],
      textUpdatedAt?: number
    ) => {
      const patch = analysisPayloadPatchFromResults(results, textUpdatedAt);
      if (patch) useBookStore.getState().setChapterAnalysisPayload(chapterId, patch);
    };
    /**
     * Fork-Join аналитики: группа этапов, которые можно выполнить одной паузой
     * вместо трёх последовательных. Только по явной настройке и только если
     * набралось хотя бы два этапа — одиночный этап делить не с кем.
     */
    // Параллельность решает провайдер аналитических этапов: у локального сервера
    // форк часто ломает стрим и кэш, а у облачного — наоборот, экономит паузы.
    // Провайдер берём у первого этапа группы; группы нет — у провайдера статьи
    // по умолчанию, дальше она всё равно пустая.
    const forkCandidates = analysisStagesInApi(stages, runChannel);
    // Внутри прогона модель принадлежит этапу, а не «запомненной» модели агента:
    // иначе решение о параллельном форке принималось бы по чужому провайдеру.
    const forkProvider = forkCandidates[0]
      ? resolveCallRoute(resolveStageModelRoute(forkCandidates[0])).primary.provider
      : useSettingsStore.getState().settings.defaultProvider;
    const forkStages = resolveTokenSaving(forkProvider).parallelAnalysis ? forkCandidates : [];
    const forkedAgents = new Set(forkStages.map(item => item.agentId));
    let forkDone = forkedAgents.size < 2;
    // «Мир» уже применялся в этой главе — после ревизии его нужно повторить.
    let worldApplied = false;
    /**
     * «Мир» в API вернул паспорт и применил его. Тогда отдельный запрос
     * `chapterMeta` после ревизии не нужен; если `meta` не пришёл — соберём
     * паспорт фолбэком, а не оставим итог от черновика.
     */
    let passportAppliedByWorld = false;

    /**
     * Пауза «план главы перед прозой». Включена только галочкой книги и только
     * один раз на главу. «Пересобрать план» повторяет этап плана честно — расход
     * токенов виден в мониторе, а пауза после этого показывается снова.
     *
     * @returns `false` — прогон остановлен на паузе.
     */
    const runPlanPause = async (): Promise<boolean> => {
      let rounds = 0;
      for (;;) {
        const outcome = await askPlanBeforeProse({
          chapterNumber,
          stages,
          enabled: readBook()?.generationConfig?.pauseBeforeProse === true,
          asked: planAskedRef.current.has(chapterNumber),
          stopped: () => stopRef.current,
          setPending: setPendingPlan,
          setStatus: setStatusMessage,
          waitForChoice: waitForPlan,
        });
        if (!outcome.proceed) return false;
        if (outcome.regenerate && rounds < 1) {
          rounds += 1;
          const planStage = stages.find(item => item.kind === 'plan');
          const target = getChapter();
          if (!planStage || !target) return true;
          setStep(planStage);
          const result = await runStageHere(planStage, true);
          if (stopRef.current) return false;
          if (result?.kind === 'plan') {
            if (result.plan) {
              useBookStore.getState().updateChapterPlan(target.id, result.plan, result.kind === 'plan' ? result.scenePlan : undefined);
            }
            if (result.title) {
              useBookStore.getState().updateChapterTitle(target.id, result.title, { source: 'ai' });
            }
          }
          // Новый план показываем тем же окном: автор решает уже по свежему тексту.
          continue;
        }
        planAskedRef.current.add(chapterNumber);
        return true;
      }
    };

    /** Текст изменился после ревизии — повторяем «Мир», если он уже был: канон не должен отставать. */
    const rerunWorldIfApplied = async () => {
      const target = getChapter();
      const worldStage = pickWorldStage(stages);
      if (!worldApplied || !worldStage || !target) return;
      setStep(worldStage);
      const result = await runStageHere(worldStage, false, { autoRepairQuotes: true });
      if (result?.kind === 'world') {
        const current = getChapter();
        if (!current || stopRef.current) return;
        if (isWorldDiffStale(target.content ?? '', current.content ?? '')) {
          throw new Error(WORLD_TEXT_CHANGED_MESSAGE);
        }
        const guarded = guardWorldDiff(chapterNumber, result.diff);
        useBookStore.getState().applyEntityDiff(target.id, guarded.diff, {
          // Все записи отброшены проверкой цитат — главу нельзя считать учтённой.
          actualize: countDiffItems(guarded.diff) > 0 || result.rejected.length === 0,
        });
        // Журнал факта: агрегат для карточки «что изменилось за прогон».
        useRunStore.getState().addEntityChanges(chapterNumber, guarded.diff);
        useBookStore.getState().setChapterWorldRejected(target.id, result.rejected);
        notifyRejectedQuotes(result.rejected);
        // Повтор «Мира» после ревизии — последний взгляд на текст: если он
        // принёс паспорт, это и есть итог главы, а не версия после прозы.
        const freshBook = readBook();
        // Текст изменился: старый паспорт больше не относится к нему. Если
        // повтор «Мира» не принёс новый — конец главы соберёт его фолбэком.
        passportAppliedByWorld = false;
        if (result.meta && freshBook) {
          applyWorldPassport(freshBook, target, result.meta, chapterNumber);
          passportAppliedByWorld = true;
        }
      }
    };

    for (const stage of stages) {
      if (stopRef.current) return { stopped: true, carry };

      const chapter = getChapter();
      if (!chapter) continue;
      // Текст на входе этапа: по нему же считается пропуск в таймлайне.
      const contentBefore = !!chapter.content?.trim();
      const currentBook = readBook();
      const alreadyDone = !!currentBook && isStageDone(stage, currentBook, chapter);
      if (alreadyDone) {
        // Успешный этап уже есть в книге: не повторяем платный вызов, а
        // продолжаем с первого незавершённого этапа главы.
        precompletedStages.add(stage.id);
      } else switch (stage.kind) {
        case 'plan': {
          // План строится не через `runStage`: канал проверяем до обращения к API.
          if (isExternalForRun(stage)) {
            if (await waitForManualStage(stage)) return { stopped: true, carry };
            // План уже применён вручную — для зависимой цепочки берём его из книги.
            if (mode === 'dependent' && !carry) carry = getChapter()?.plan?.trim() || carry;
            break;
          }
          setStep(stage);
          const prior = mode === 'dependent' ? carry || undefined : undefined;
          if (stage.agentId === 'outliner') {
            // Книга читается здесь, а не берётся снимком: Библия и предыдущий
            // план могли измениться на прошлом этапе.
            const currentBook = readBook();
            if (!currentBook) return { stopped: true, carry };
            // Маршрут этапа передаём явно: иначе headless-«План» игнорировал
            // выбранную модель и резерв, а ручной запуск — нет.
            const route = resolveCallRoute(resolveStageModelRoute(stage));
            const directive = useRunStore.getState().runDirective ?? undefined;
            let planned = await runChapterPlanner(
              currentBook,
              chapterNumber,
              append,
              prior,
              route,
              directive
            );
            // Тонкий план не отдаём писателю: один повтор без стрима в UI,
            // берём более длинный вариант. Если и он короткий — предупреждение.
            if (planned.plan.trim().length < 220) {
              const retry = await runChapterPlanner(
                currentBook,
                chapterNumber,
                undefined,
                prior,
                route,
                directive
              );
              if (retry.plan.trim().length > planned.plan.trim().length) planned = retry;
            }
            const { title, plan, scenePlan } = planned;
            if (plan) {
              useBookStore.getState().updateChapterPlan(chapter.id, plan, scenePlan);
              notifyThinPlan(plan, chapterNumber);
            }
            if (title) {
              useBookStore.getState().updateChapterTitle(chapter.id, title, { source: 'ai' });
            }
            // Провенанс плана: своим путём он не проходил `runStageHere`, поэтому
            // в аналитике у этапа плана не было ни модели, ни версии промпта.
            recordStageRunMeta(
              chapter.id,
              stage,
              buildStageRunMeta(currentBook, stage, { route })
            );
            if (!carry) carry = plan;
            break;
          }
          // Свой агент на плане: тот же диспетчер по `agentId` и тот же `kind`.
          const planResult = await runStageHere(stage, true);
          if (!planResult) {
            if (stopRef.current) return { stopped: true, carry };
            break;
          }
          if (planResult.kind === 'plan') {
            if (planResult.plan) {
              useBookStore.getState().updateChapterPlan(
                chapter.id,
                planResult.plan,
                planResult.kind === 'plan' ? planResult.scenePlan : undefined
              );
              notifyThinPlan(planResult.plan, chapterNumber);
            }
            if (planResult.title) {
              useBookStore
                .getState()
                .updateChapterTitle(chapter.id, planResult.title, { source: 'ai' });
            }
            if (!carry) carry = planResult.plan;
          }
          break;
        }

        case 'prose': {
          if (chapter.content?.trim()) break;
          // План-гейт: плохой план нельзя исправить прозой. P0 (учреждение вне
          // канона) останавливает главу до записи текста; P1 — предупреждение.
          const planGateBook = readBook();
          if (planGateBook) {
            const planIssues = evaluatePlanGate(planGateBook, chapterNumber);
            for (const issue of planIssues) {
              pushRunEvent({ kind: issue.severity === 'P0' ? 'error' : 'warning', text: issue.message, chapterNumber });
            }
            const blockers = planIssues.filter(issue => issue.severity === 'P0');
            if (blockers.length > 0) {
              publishInsights(analysisResults);
              throw new Error(`Глава ${chapterNumber}: план не проходит проверку канона. ${blockers[0].message}`);
            }
          }
          // Пауза «план главы» стоит перед прозой: правка плана меняет весь текст.
          if (!(await runPlanPause())) return { stopped: true, carry };
          setStep(stage);
          const result = await runStageHere(stage, true, { autoLearnStyle: true });
          if (!result) {
            // Этап выполнен вручную: итог берём из книги, чтобы зависимая
            // цепочка получила контекст следующей главы.
            if (stopRef.current) return { stopped: true, carry };
            const filled = getChapter();
            carry = filled?.summary || filled?.content?.slice(0, 400) || carry;
            break;
          }
          // Пустая проза — ошибка, а не «Готово»: раньше ветка молча выходила
          // (`break`), и автор получал пустую главу с успешным статусом.
          if (result.kind === 'prose' && !result.prose.trim()) {
            throw new Error(emptyResponseMessage());
          }
          if (result.kind === 'prose') {
            const target = getChapter();
            if (!target || stopRef.current) return { stopped: true, carry };
            if (target.content?.trim()) {
              throw new Error(`Главу ${chapterNumber} изменили во время генерации. Сохранён текст автора.`);
            }
            useBookStore
              .getState()
              .updateChapterContent(
                chapter.id,
                result.prose,
                true,
                `Непрерывная генерация: глава ${chapterNumber}`,
                result.summary,
                result.continuationSuggestions,
                result.title
              );
            // Канон проверяем сразу после прозы: имена, классы, возраст и
            // запрещённая лексика не должны доживать до «Мира», где их уже
            // трудно отличить от факта. Это предупреждение, а не блок: автор
            // видит точную цитату и решает, править текст или канон.
            const canonBook = readBook();
            if (canonBook) {
              const issues = checkCanon(result.prose, canonBook);
              if (issues.length > 0) {
                pushRunEvent({
                  kind: 'warning',
                  text: `Канон: ${issues
                    .slice(0, 3)
                    .map(issue => issue.message)
                    .join('; ')} · глава ${chapterNumber}`,
                  chapterNumber,
                });
              }
              // Быстрые симптомы нейрослома: канцелярская плотность и рубленый
              // диалог. Это не «стиль», а сигнал, что сцена держится на бумагах.
              const slop = buildProseQualityReport(result.prose).issues.filter(issue =>
                ['document-density', 'short-reply-run'].includes(issue.kind)
              );
              if (slop.length > 0) {
                pushRunEvent({
                  kind: 'warning',
                  text: `Стиль: ${slop.map(issue => issue.message).join('; ')} · глава ${chapterNumber}`,
                  chapterNumber,
                });
              }
            }
            if (canonBook) {
              const range = resolveChapterWordRange(canonBook);
              const words = countWords(result.prose);
              const low = Math.round(range.min * 0.85);
              const high = Math.round(range.max * 1.15);
              if (words < low || words > high) {
                pushRunEvent({
                  kind: 'warning',
                  text: `Объём главы ${words} слов вне диапазона ${range.min}–${range.max} (±15%). Сожмите или расширьте сцену · глава ${chapterNumber}`,
                  chapterNumber,
                });
              }
            }
            // Паспорт собирается в конце главы, когда текст уже прошёл ревизию
            // и «Мир». Сборка сразу после прозы фиксировала итог черновика.
          }
          break;
        }

        case 'world': {
          if (!chapter.content?.trim()) break;
          // Текст мог измениться между вызовом и применением (принятая ревизия
          // пришла позже старта «Мира»). Один раз повторяем этап по актуальному
          // тексту, а не останавливаем весь прогон.
          let worldRetried = false;
          for (;;) {
          // Версия текста на старте «Мира»: ответ относится к ней. Если автор
          // правил главу, пока модель думала, дифф применять нельзя — он опишет
          // уже не тот текст. У ревизии та же проверка есть; здесь она раньше
          // отсутствовала.
          const contentBeforeWorld = getChapter()?.content ?? '';
          setStep(stage);
          const result = await runStageHere(stage, false, { autoRepairQuotes: true });
          if (!result) {
            if (stopRef.current) return { stopped: true, carry };
            // Внешний «Мир»: дифф применил автор в чате, и прогон продолжился
            // только после «Применить». Значит, канон уже обновлён — после
            // ревизии его тоже нужно повторить, как и в API-ветке.
            if (stage.kind === 'world') worldApplied = true;
            break;
          }
          if (result.kind === 'world') {
            if (result.repaired) {
              // Частичный ответ, прошедший схему, — не полный канон. Не
              // останавливаем прогон (данные валидны), но автор видит причину.
              pushRunEvent({
                kind: 'warning',
                text: `Ответ «Мира» был восстановлен из оборванного JSON — проверьте новые записи канона · глава ${chapterNumber}`,
                chapterNumber,
              });
            }
            const contentAfterWorld = getChapter()?.content ?? '';
            if (isWorldDiffStale(contentBeforeWorld, contentAfterWorld)) {
              if (!worldRetried) {
                worldRetried = true;
                pushRunEvent({
                  kind: 'warning',
                  text: `Текст главы изменился во время «Мира» — повторяем по текущему тексту · глава ${chapterNumber}`,
                  chapterNumber,
                });
                continue;
              }
              failedStages.add(stage.id);
              timelineRef.current = markStageFinished(
                timelineRef.current,
                chapterNumber,
                stage.id,
                'failed'
              );
              pushRunEvent({
                kind: 'error',
                text: `Текст главы изменился во время «Мира» — дифф не применён · глава ${chapterNumber}`,
                chapterNumber,
              });
              throw new Error(WORLD_TEXT_CHANGED_MESSAGE);
            }
            const guarded = guardWorldDiff(chapterNumber, result.diff);
            useBookStore.getState().applyEntityDiff(chapter.id, guarded.diff, {
              actualize: countDiffItems(guarded.diff) > 0 || result.rejected.length === 0,
            });
            useRunStore.getState().addEntityChanges(chapterNumber, guarded.diff);
            useBookStore.getState().setChapterWorldRejected(chapter.id, result.rejected);
            notifyRejectedQuotes(result.rejected);
            // Паспорт из того же ответа: «Мир» последний и видит финальный
            // текст, поэтому его итог и есть паспорт главы. Сбой паспорта не
            // отменяет канон — `result.meta` просто `null`.
            const freshBook = readBook();
            if (result.meta && freshBook) {
              applyWorldPassport(freshBook, chapter, result.meta, chapterNumber);
              passportAppliedByWorld = true;
            }
            worldApplied = true;
          }
          break;
          }
          break;
        }

        case 'analysis': {
          if (!chapter.content?.trim()) break;
          if (forkedAgents.has(stage.agentId)) {
            // Вся группа выполняется один раз — на первом её этапе. Остальные
            // только отмечаются завершёнными в таймлайне ниже.
            if (!forkDone) {
              forkDone = true;
              // Версия текста на **старте** анализа, а не после ответа: иначе
              // предупреждение «замечания устарели» никогда не сработает.
              const forkVersion = getChapter()?.contentUpdatedAt;
              const forked = await runAnalysisFork({
                chapterNumber,
                stages: forkStages,
                setStep,
                stopRef,
                // Форк ходит в API напрямую: пауза внутри группы подвесила бы её.
                runStageDirect: forkStage => runStageDirect(forkStage),
              });
              if (stopRef.current) return { stopped: true, carry };
              // Этапы, которым нужен ручной чат, выходят из группы и встают
              // обычной последовательной паузой — по одному, с тем же диалогом.
              for (const manualStage of forked.needsExternal) {
                if (await waitForManualStage(manualStage)) return { stopped: true, carry };
              }
              for (const failedStage of forked.failed) {
                failedStages.add(failedStage.id);
                timelineRef.current = markStageFinished(
                  timelineRef.current,
                  chapterNumber,
                  failedStage.id,
                  'failed'
                );
              }
              if (forked.results.length > 0) {
                const forkResults = forked.results.map(result => ({
                  ...result,
                  textUpdatedAt: forkVersion,
                }));
                // Свежий ответ того же агента заменяет восстановленный из
                // payload старый: в паспорте правок не должно быть дублей.
                const freshIds = new Set(forkResults.map(result => result.agentId));
                const kept = analysisResults.filter(item => !freshIds.has(item.agentId));
                analysisResults.length = 0;
                analysisResults.push(...kept, ...forkResults);
                publishInsights(analysisResults);
                persistAnalysisPayload(getChapter()?.id ?? chapter.id, forkResults, forkVersion);
              }
              // Сбой обязательного analysis-этапа не должен тихо пропускаться:
              // останавливаем главу, чтобы следующий запуск продолжил с него, а
              // не ушёл в ревизию/следующую главу без Критики.
              if (forked.failed.length > 0) {
                const labels = forked.failed.map(item => `«${item.label}»`).join(', ');
                const error = new Error(
                  `Не выполнен обязательный этап главы ${chapterNumber}: ${labels}. Прогон остановлен, чтобы не пропустить этап.`
                );
                pushRunEvent({
                  kind: 'error',
                  text: error.message,
                  chapterNumber,
                });
                throw error;
              }
            }
            break;
          }
          setStep(stage);
          // Версия до запроса: правка во время ожидания не должна выдаваться
          // за текст, по которому получены замечания.
          const stageVersion = getChapter()?.contentUpdatedAt;
          const result = await runStageHere(stage, true);
          if (!result) {
            if (stopRef.current) return { stopped: true, carry };
            break;
          }
          // Пропущенный результат (проверки выключены) — не замечание: в
          // «Замечаниях» он печатался бы JSON-блобом.
          if (result.kind === 'analysis' && !result.skipped) {
            const entry: AnalysisResult = {
              agentId: stage.agentId,
              text: result.text,
              textUpdatedAt: stageVersion,
            };
            const existingIndex = analysisResults.findIndex(
              item => item.agentId === entry.agentId
            );
            if (existingIndex >= 0) analysisResults[existingIndex] = entry;
            else analysisResults.push(entry);
            // Замечания сразу видны в доке: автор оценивает работу Критика, не
            // выходя из прогона.
            publishInsights(analysisResults);
            persistAnalysisPayload(chapter.id, [entry], stageVersion);
          }
          break;
        }

        case 'revision': {
          /**
           * Пауза «замечания → ревизия». Срабатывает, когда замечания есть, этап
           * ревизии работает через API, автор не снял галочку и ещё не сказал
           * «больше не спрашивать». Выбранные замечания уходят в ревизию вместо
           * всех подряд.
           */
          // Внешние analysis-этапы лежат в `chapterInsights`: пауза должна
          // показывать их вместе с API-замечаниями, иначе автор не может
          // выбрать то, за что уже заплатил.
          const storedInsights = useRunStore.getState().chapterInsights;
          const pauseResults =
            storedInsights?.chapterNumber === chapterNumber
              ? [...analysisResults, ...storedInsights.results].filter(
                  (item, index, all) =>
                    all.findIndex(
                      other => other.agentId === item.agentId && other.text === item.text
                    ) === index
                )
              : analysisResults;
          const critiquePause = await maybePauseForCritique({
            wanted:
              stage.agentId === 'reviser' &&
              !!chapter.content?.trim() &&
              (readBook()?.generationConfig?.pauseBeforeRevision ??
                useSettingsStore.getState().pauseBeforeRevision),
            passAll: passAllCritiqueRef.current,
            chapterNumber,
            results: pauseResults,
            markStage: () => setStep(stage),
            pause: pauseForCritique,
          });
          if (critiquePause.stopped) return { stopped: true, carry };
          passAllCritiqueRef.current = critiquePause.passAll;
          const brief: RevisionBrief | undefined = critiquePause.brief;
          const skipRevision = critiquePause.skipRevision === true;

          const outcome = await runRevisionStage(stage, {
            // Ревизия читает книгу в момент вызова: ревизия запускается после
            // аналитики, а та могла дописать провенанс и замечания.
            readBook,
            chapter,
            chapterNumber,
            analysisResults,
            append,
            setStep,
            stopRef,
            hadContentAtStart,
            isExternalForRun,
            waitForManualStage,
            runStageHere,
            rerunWorldIfApplied,
            openTextProposal: proposal => onRevisionProposalRef.current?.(proposal),
            brief,
            skipRevision,
            skipRevisionWhenClean: skipRevisionWhenCleanRef.current,
            setStatus: setStatusMessage,
            requestQualityGate: calls => qualityGate.request(chapterNumber, calls),
          });
          if (outcome.stopped) return { stopped: true, carry };
          if (outcome.skipped) skippedStages.add(stage.id);
          // Ревизия, отклонённая гейтом/проверкой, не должна выглядеть «Готово»
          // только потому, что текст главы существует. И прогон не идёт дальше:
          // иначе следующая глава стартовала бы при незавершённой ревизии.
          if (outcome.rejected) {
            failedStages.add(stage.id);
            const error = new Error(
              `Ревизия главы ${chapterNumber} не применена — этап оставлен незавершённым. Прогон остановлен, чтобы не пропустить правку; при следующем запуске он продолжится с этого этапа.`
            );
            pushRunEvent({ kind: 'error', text: error.message, chapterNumber });
            throw error;
          }
          break;
        }
      }

      timelineRef.current = markStageFinished(
        timelineRef.current,
        chapterNumber,
        stage.id,
        precompletedStages.has(stage.id)
          ? 'done'
          : stageFinishStatus(stage.kind, {
              hasText: contentBefore,
              // Ревизия теперь выполняется и по уже написанной главе, если её
              // этап не был закрыт: не помечаем реальный прогон как «пропуск».
              hadContentAtStart: stage.kind === 'revision' ? false : hadContentAtStart,
              reportedSkipped: skippedStages.has(stage.id),
              reportedFailed: failedStages.has(stage.id),
            })
      );
    }

    // Паспорт — только по финальному тексту: проза → ревизия → «Мир». Раньше
    // он собирался сразу после прозы, и следующая глава планировалась по итогу
    // черновика. Если «Мир» в API уже принёс паспорт, второй запрос не нужен;
    // если не принёс — собираем фолбэком, а не оставляем пустоту.
    const finishedChapter = getChapter();
    // Сверяем окончательный текст с каноном ДО «Мира»: новые факты из самой
    // проверяемой главы не должны задним числом оправдывать противоречия.
    if (finishedChapter && finishedChapter.content !== initialChapter.content) {
      const quality = scoreChapter(finishedChapter.content ?? '', initialBook);
      const summary = `Глава ${chapterNumber} · автоматическая проверка ${quality.score}/100 · замечаний по канону: ${quality.canonIssues}, по прозе: ${quality.proseIssues}`;
      pushRunEvent({
        kind: quality.passed ? 'stage' : 'warning',
        text: quality.passed ? summary : `${summary}. Нужна редактура.`,
        chapterNumber,
      });
      if (quality.critical.length) {
        publishInsights(analysisResults);
        throw new Error(`Глава ${chapterNumber}: проверьте текст перед продолжением. P0: ${quality.critical.slice(0, 3).join('; ')}`);
      }
    }
    if (
      metaAfterProseEnabled() &&
      finishedChapter?.content?.trim() &&
      !passportAppliedByWorld &&
      // Глава была написана до старта и уже имеет паспорт — пересобирать его
      // в конце прогона нечего. Иначе каждый частичный прогон вставал бы на
      // паспорте уже готовой главы.
      (!hadContentAtStart || !finishedChapter.summary?.trim())
    ) {
      // Канал прогона сильнее настройки служебного агента: free-пресет не
      // должен тратить ключ API на паспорт главы. Если все включённые этапы
      // внешние (free/assist-контур), паспорт тоже остаётся в чате, даже когда
      // режим прогона — «по пайплайну».
      const allStagesExternal = stages
        .filter(stage => stage.enabled)
        .every(stage => stageChannelForRun(stage, runChannel) === 'external');
      const metaChannel = allStagesExternal
        ? 'external'
        : launchMetaChannel(readBook(), 'chapterMeta', runChannel);
      const keyPresent = hasActiveApiKey();
      const metaOutcome = await collectChapterMetaInRun({
        chapterId: finishedChapter.id,
        chapterNumber,
        apiAllowed: keyPresent && (metaChannel === 'api' || metaApiForRunRef.current),
        reason: metaChannel === 'api' && !keyPresent ? 'no-key' : 'manual',
        setPending: setPendingChapterMeta,
        waitForChoice: waitForChapterMeta,
        setStatus: setStatusMessage,
        stopped: () => stopRef.current,
        rememberApiForRun: () => {
          metaApiForRunRef.current = true;
        },
      });
      if (metaOutcome.stopped) return { stopped: true, carry };
    }
    // Итог главы для следующего плана — тоже после финальной правки.
    const filled = getChapter();
    carry = filled?.summary || filled?.content?.slice(0, 400) || carry;

    timelineRef.current = markChapterDone(timelineRef.current, chapterNumber);
    // Финальный снимок замечаний главы: ревизия могла пройти, но вкладка
    // «Замечания» продолжает показывать, что сказал анализ (с подписью «до ревизии»).
    publishInsights(analysisResults);
    return { stopped: false, carry };
  }
