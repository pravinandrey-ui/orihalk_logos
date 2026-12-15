import { useCallback, useRef } from 'react';
import { useBookStore } from '../stores/useBookStore';
import { useRunStore, pushRunEvent } from '../stores/useRunStore';
import type { ChapterInsights, ContinuousProgress } from '../stores/useRunStore';
import { useApiStatsStore } from '../stores/useApiStatsStore';
import { GenerationChannel } from '../types/book';
import type { GenerationMode } from './continuousRunMode';
import { PipelineStage } from '../types/pipeline';
import { hasActiveApiKey, stageChannelForRun } from '../utils/pipelineResolve';
import { getSessionChannel, launchMetaChannel } from '../utils/launchChannel';
import {
  resolveCallRoute,
  resolveStageModelRoute,
} from '../utils/stageModelRouting';
import { resolveTokenSaving } from '../utils/tokenSaving';
import {
  analysisStagesInApi,
  runChapterPlanner,
  runStage,
  StageOutput,
  StageRunOptions,
  StageRunResult,
} from '../agents/runner';
import { hasStageRoute } from '../agents/runner/stageRunner';
import { reportError } from '../utils/errorReporter';
import { emptyResponseMessage, stageKindMismatchMessage } from '../data/errorMessages';
import { AnalysisResult } from '../utils/revisionBrief';
import {
  analysisPayloadPatchFromResults,
  analysisResultsFromPayload,
} from '../utils/chapterAnalysisPayload';
import { runAnalysisFork } from './continuousAnalysisFork';
import { pickWorldStage } from '../utils/pipelineRunGuards';
import { runRevisionStage } from './continuousRevisionStage';
import { isAbortError } from './continuousBibleGuard';
import { isWorldDiffStale, WORLD_TEXT_CHANGED_MESSAGE } from './continuousWorldGuard';
import { ensureBibleActualized, ensureChapter } from './continuousChapterPrep';
import { captureMirrorBackup } from './useAutoMirror';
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
import { flushPendingContent } from '../utils/pendingEdits';
import { recordStageCompletion, recordStageRunMeta } from '../utils/runTelemetry';
import { buildStageRunMeta } from '../utils/analyticsProvenance';
import { askIdeasForChapter } from './continuousIdeas';
import { askPlanBeforeProse } from './continuousPlanPause';
import { runFinaleContour } from './continuousFinaleContour';
import { collectChapterMetaInRun } from './continuousChapterMetaPause';
import { applyWorldPassport, metaAfterProseEnabled } from '../components/workspace/chapterMetaRun';
import { MAX_RUN_CHAPTERS } from './continuousFinaleContinue';
import {
  createRunTimeline,
  extendRunTimeline,
  markChapterDone,
  markChapterRunning,
  markStageActive,
  markStageFinished,
  stageFinishStatus,
} from './continuousRunTimeline';
import { createChapterProgressReporter, stepProgress } from './continuousProgressStep';
import {
  ChapterMetaChoice,
  CritiqueChoice,
  externalStageMessage,
  FinaleContinueChoice,
  IdeasChoice,
  PendingChapterMeta,
  PendingCritique,
  PendingExternalStage,
  PendingFinale,
  PendingIdeas,
  PendingPlan,
  PlanChoice,
  useContinuousPauses,
} from './continuousPauses';
import { createPauseForCritique, maybePauseForCritique } from './continuousCritiquePause';
import { createRequestQualityGate, createResumeQualityGate } from './continuousQualityGate';
import { resolveBookTargetChapter, resolveRunStart } from './continuousStartPlan';
import { isStageDone } from '../utils/stageStatus';
import type { RejectedDiffRecord, RevisionBrief } from '../types/revision';
import { useSettingsStore } from '../stores/useSettingsStore';
import { countLabel } from '../utils/pluralize';

/**
 * Авто-прогон: диалога «Обновление мира» нет, поэтому о записях без дословной
 * цитаты говорит **событие журнала**, а не тост.
 *
 * Почему не тост: на одну главу их могло вылететь три (Мир без цитаты, обрыв
 * главы, ошибка), и полоса дока тонула в уведомлениях. Теперь предупреждение
 * копится счётчиком в доке («Предупреждения · 3»), живёт в журнале событий и
 * показывается браузерным уведомлением только если это пауза
 * (`utils/runNotifications.ts`).
 */
/** Тонкий план — не ошибка, но сигнал: писателю не хватит контракта. */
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

/**
 * Временный сбой модели, который имеет смысл повторить, а не ронять прогон.
 *
 * Ночной прогон остановился на `HTTP 502: relay ... ECONNREFUSED`: сервер
 * модели моргнул, а вместе с ним — вся очередь глав. Повтор главы безопаснее
 * ручного перезапуска: частичный текст перезапишется, готовые главы не тронуты.
 */
export function isTransientModelError(message: string): boolean {
  const text = (message || '').toLowerCase();
  return [
    'econnrefused',
    'econnreset',
    'etimedout',
    'http 502',
    'http 503',
    'http 504',
    'failed to fetch',
    'network request failed',
    'relay:',
    'connection refused',
    'socket hang up',
  ].some(fragment => text.includes(fragment));
}

/** «1 глава / 2 главы / 5 глав» — единый текст статуса остановки. */
function chaptersWord(count: number): string {
  return countLabel(count, ['глава', 'главы', 'глав']);
}

/**
 * Общий предохранитель прогона: не даёт одному зависшему вызову (или цепочке
 * ретраев) держать сессию сутками. Не заменяет лимит токенов и таймауты
 * провайдера — это последняя граница, а не обычный сценарий.
 */
const RUN_DEADLINE_MS = 8 * 60 * 60 * 1000;

/**
 * Сколько раз глава повторяется целиком после временного сбоя модели.
 * Внутри одного вызова транспорта уже есть ограниченный повтор (`llmClient`),
 * поэтому больше трёх попыток главы означало бы лавину платных запросов.
 */
export const MAX_CHAPTER_ATTEMPTS = 3;

/** Пауза перед повтором главы, которая просыпается сразу по «Стоп». */
function pauseBeforeChapterRetry(ms: number, stopped: () => boolean): Promise<void> {
  return new Promise(resolve => {
    let remaining = Math.max(0, ms);
    const tick = () => {
      if (stopped() || remaining <= 0) {
        resolve();
        return;
      }
      const slice = Math.min(100, remaining);
      remaining -= slice;
      globalThis.setTimeout(tick, slice);
    };
    tick();
  });
}

/**
 * Канал прогона с учётом сегмента сессии.
 *
 * Сегмент `Пайплайн | API | Чат` сильнее и выбора в диалоге, и настройки книги:
 * «Чат» уводит в чат любой запуск (API не тратится), «API» — любой через
 * провайдера. «Пайплайн» оставляет прежний порядок: диалог → книга.
 *
 * Читаем стор **в момент решения** (а не в замыкании рендера): кнопка и прогон
 * обязаны видеть один и тот же выбор.
 */
function sessionRunChannel(explicit?: GenerationChannel): GenerationChannel | undefined {
  const session = getSessionChannel();
  if (session === 'api' || session === 'external') return session;
  return explicit;
}

// Паузы и их тексты живут в `continuousPauses`: здесь только прогон.
export { externalStageMessage, finaleStageMessage } from './continuousPauses';
export type {
  ChapterMetaChoice,
  CritiqueChoice,
  FinaleContinueChoice,
  IdeasChoice,
  PendingChapterMeta,
  PendingCritique,
  PendingExternalStage,
  PendingFinale,
  PendingIdeas,
} from './continuousPauses';

// Замечания главы и прогресс прогона живут в эфемерном сторе: монитор дока
// подписан на него, а не на весь хук.
export type { ChapterInsights, ContinuousProgress } from '../stores/useRunStore';

interface StartOptions {
  /**
   * Сколько глав сгенерировать — размер прогона, а не целевое число глав книги.
   * По умолчанию равен остатку до финала.
   */
  chaptersToGenerate?: number;
  /** С какой главы начать (номер). По умолчанию — с активной. */
  startNumber?: number;
  /** Выполняемые этапы (переопределяет пайплайн книги), по id. */
  stageIds?: string[];
  /** Пауза и подтверждение между главами. */
  pauseBetweenChapters?: boolean;
  /** Статичный контур или зависимая цепочка (план N из итога N-1). */
  mode?: GenerationMode;
  /** Канал прогона (переопределяет `generationConfig.channel` книги). */
  channel?: GenerationChannel;
  /** Готовые планы из диалога «Сценарий книги» — применяются до генерации. */
  chapterPlans?: Array<{ number: number; plan: string }>;
  /**
   * «Передавать все идеи в работу»: прогон не спрашивает про идеи, а сразу
   * записывает в главу-источник все её идеи. Действует только на этот прогон.
   */
  passAllIdeas?: boolean;
  /**
   * «Пропускать ревизию, если замечаний нет»: пропуск возможен только с этой
   * галочкой и только при пустом паспорте правок и оценке не ниже порога.
   * Действует на текущий прогон; сама галочка запоминается устройством
   * (`utils/uiPrefs`).
   */
  skipRevisionWhenClean?: boolean;
  /**
   * «Указание на этот прогон» («больше действия, меньше описаний природы»).
   * Сессионное: в книгу не пишется, умирает вместе с прогоном.
   */
  runDirective?: string;
  /** Жёсткий лимит токенов этого прогона; `null` — без лимита. */
  stopTokens?: number | null;
}

export interface ContinuousGenerationController {
  isRunning: boolean;
  /** «Стоп» нажат, цикл ещё доходит до `finally` — закрывать уже можно. */
  isStopping: boolean;
  progress: ContinuousProgress | null;
  awaitingContinue: boolean;
  statusMessage: string | null;
  error: string | null;
  /**
   * Этап, который прогон ждёт выполнить вручную во внешнем чате. Прогон при этом
   * жив: после применения ответа UI вызывает `resumeExternal()`, и прогон сам
   * идёт к следующему этапу и главе.
   */
  pendingExternalStage: PendingExternalStage | null;
  /** Продолжить прогон после ручного применения ответа внешнего чата. */
  resumeExternal: () => void;
  /**
   * Прогон ждёт финализацию: пред-финальная глава написана, открытые основные
   * линии остались — нужен план завершения.
   * Прогон жив — после применения/закрытия диалога UI вызывает `resumeAfterFinale`.
   */
  pendingFinale: PendingFinale | null;
  /**
   * Продолжить прогон после финализации. `continueRun` — автор решил дописать
   * главы, которые добавил план, в этом же прогоне.
   */
  resumeAfterFinale: (choice?: FinaleContinueChoice) => void;
  /**
   * Прогон ждёт паспорт главы: название, итог и идеи нужны следующей главе как
   * контекст. Прогон жив до `resumeChapterMeta` / `stop`.
   */
  pendingChapterMeta: PendingChapterMeta | null;
  /** Ответ на паузу паспорта: применить в чате, пропустить или через API дальше. */
  resumeChapterMeta: (choice: ChapterMetaChoice) => void;
  /**
   * Прогон ждёт выбора идей перед планом следующей главы (мастер прозы
   * сформировал идеи продолжения). Прогон жив до `resumeIdeas` / `stop`.
   */
  pendingIdeas: PendingIdeas | null;
  /** Передать выбор идей: пустой список — «в работу не взято ничего». */
  resumeIdeas: (choice: IdeasChoice) => void;
  /**
   * Прогон ждёт решения о замечаниях перед ревизией: анализ собрал замечания,
   * автор отмечает, что передать Мастеру ревизии. Прогон жив до `resumeCritique`.
   */
  pendingCritique: PendingCritique | null;
  /** Передать выбранные замечания в ревизию (пустой бриф — без правок). */
  resumeCritique: (choice: CritiqueChoice) => void;
  /** Прогон ждёт согласия на оценку ревизии («до/после» — вызовы Критика). */
  pendingQualityGate: { chapterNumber: number; calls: number } | null;
  /**
   * Ответ на паузу оценки: `false` — применить ревизию без дельты.
   * `remember` — «больше не спрашивать в этой сессии» (память сессии, не книга).
   */
  resumeQualityGate: (assess: boolean, remember?: boolean) => void;
  /** Замечания analysis-этапов текущей главы прогона (вкладка «Замечания»). */
  chapterInsights: ChapterInsights | null;
  /** Прогон ждёт проверки плана главы перед прозой (пауза книги, выключена по умолчанию). */
  pendingPlan: PendingPlan | null;
  /** «Написать главу» (возможно, с правкой плана) или «Пересобрать план». */
  resumePlan: (choice: PlanChoice) => void;
  start: (options?: StartOptions) => void;
  /**
   * Продолжить текущий прогон. `disableFurtherPauses = true` отключает паузы
   * между главами до конца текущего прогона (кнопка «Без подтверждений»).
   */
  continueRun: (disableFurtherPauses?: boolean) => void;
  /**
   * Остановить прогон. `reason` — строка статуса для остановки не автором
   * (сторож лимита токенов); без неё статус «Остановлено автором».
   */
  stop: (reason?: string) => void;
  /**
   * Закрыть прогон: очищает эфемерный стор (док и монитор исчезают, заголовок
   * вкладки возвращается к обычному). Текст книги, журнал API и статистика
   * расходов не трогаются — прогон это сессия. Во время прогона недоступно.
   */
  closeRun: () => void;
  clearError: () => void;
}

/**
 * Непрерывная генерация книги по активному пайплайну.
 *
 * Последовательно проходит главы и выполняет этапы пайплайна; в режиме
 * «зависимой цепочки» план каждой следующей главы строится из итога предыдущей,
 * а этапы диспетчеризуются по типу (kind) — включая свои агенты.
 *
 * **Канал прогона** (`generationConfig.channel`) решает, как выполняются этапы:
 *  - `pipeline` — у каждого этапа свой режим (текущее поведение);
 *  - `api` — все этапы через API-провайдера;
 *  - `external` — все этапы вручную во внешнем чате.
 *
 * **Внешние этапы** headless выполнить нельзя: API для них не вызывается. Прогон
 * не рвётся, а **ставится на паузу**: этап уходит в `pendingExternalStage`, UI
 * открывает `ExternalPromptDialog`, а после «Применить и продолжить» вызывается
 * `resumeExternal()` — и прогон сам идёт к следующему этапу и главе.
 */
export interface ContinuousGenerationOptions {
  /**
   * Показать предложение текста, которое прогон не вправе применить молча
   * (полный ответ ревизии, сильное ужатие). Ставится рабочей зоной позже
   * создания хука — через ref-мост, как канал внешнего этапа.
   */
  onRevisionProposal?: (proposal: import('../components/workspace/workspaceTypes').TextProposalState) => void;
}

export function useContinuousGeneration(
  options: ContinuousGenerationOptions = {}
): ContinuousGenerationController {
  // Прогресс, таймлайн, статус, ошибка и замечания — в эфемерном сторе прогона.
  const isRunning = useRunStore(state => state.isRunning);
  const isStopping = useRunStore(state => state.stopping);
  const progress = useRunStore(state => state.progress);
  const statusMessage = useRunStore(state => state.statusMessage);
  const error = useRunStore(state => state.error);
  const chapterInsights = useRunStore(state => state.chapterInsights);
  const setIsRunning = useRunStore(state => state.setRunning);
  const setStopping = useRunStore(state => state.setStopping);
  const setProgress = useRunStore(state => state.setProgress);
  const setStatusMessage = useRunStore(state => state.setStatusMessage);
  const setError = useRunStore(state => state.setError);
  const setChapterInsights = useRunStore(state => state.setChapterInsights);

  // Все паузы прогона (подтверждение, внешний чат, финал, идеи, замечания) — в своём хуке.
  const pauses = useContinuousPauses();
  const {
    awaitingContinue,
    pendingExternalStage,
    pendingFinale,
    pendingChapterMeta,
    pendingIdeas,
    pendingPlan,
    pendingCritique,
    pendingQualityGate,
  } = pauses;
  // Согласие на оценку ревизии: пауза вместо скрытого расхода ключа.
  const qualityGate = createRequestQualityGate(
    {
      setPendingQualityGate: pauses.setPendingQualityGate,
      waitForQualityGate: pauses.waitForQualityGate,
    },
    setStatusMessage
  );

  const stopRef = useRef(false);
  // Колбэк предложения ревизии меняется каждый рендер вместе с функциями
  // рабочей зоны; ref не пересоздаёт `start` и не ломает замыкание прогона.
  const onRevisionProposalRef = useRef(options.onRevisionProposal);
  onRevisionProposalRef.current = options.onRevisionProposal;
  // Причина остановки, если прогон остановил не автор (лимит токенов).
  const stopReasonRef = useRef<string | null>(null);
  const runningRef = useRef(false);
  // Разовость авто-триггера по фазам: ранняя («пора вшить закрытия») и
  // пред-финальная срабатывают каждая не более раза за прогон.
  const firedFinalePhasesRef = useRef<Set<string>>(new Set());
  // Живое значение пауз между главами: кнопка «Без подтверждений» гасит их на текущий прогон.
  const pauseBetweenChaptersRef = useRef(true);
  // «Передавать все идеи в работу» — обещание на один прогон, в книгу не пишется.
  const passAllIdeasRef = useRef(false);
  // «Больше не спрашивать про замечания» — тоже обещание на один прогон.
  const passAllCritiqueRef = useRef(false);
  // «Пропускать ревизию, если замечаний нет» — решение автора на этот прогон.
  const skipRevisionWhenCleanRef = useRef(false);
  // Главы, у которых план уже спрашивали в этом прогоне: второй раз не встаём.
  const planAskedRef = useRef<Set<number>>(new Set());
  // «Дальше в этом прогоне паспорт главы собираем через API» — обещание сессии,
  // а не настройка книги (как `passAllIdeas`).
  const metaApiForRunRef = useRef(false);
  // Живое количество глав прогона: план финала может его увеличить.
  const totalRef = useRef(0);
  // Установленная цель книги на старте прогона: граница, за которую не выходим.
  const targetChapterRef = useRef(0);
  // Таймлайн глав × этапов — в сторе прогона (источник правды для монитора).
  // Адаптер оставлен, чтобы итерации цикла писали так же, как раньше.
  const timelineRef = {
    get current() {
      return useRunStore.getState().timeline;
    },
    set current(timeline) {
      useRunStore.getState().setTimeline(timeline);
    },
  };
  const startedAtRef = {
    get current() {
      return useRunStore.getState().startedAt;
    },
  };

  const continueRun = useCallback((disableFurtherPauses?: boolean) => {
    if (disableFurtherPauses) pauseBetweenChaptersRef.current = false;
    pauses.setAwaitingContinue(false);
    pauses.releaseContinue();
    // Паузы живут на резолверах-рефах, поэтому зависимости не нужны.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Продолжает прогон после ручного применения ответа внешнего чата: снимает
   * маркер ожидания и резолвит паузу. Вызывается из `WritingWorkspace` после
   * записи результата в книгу.
   */
  const resumeExternal = useCallback(() => {
    pauses.setPendingExternalStage(null);
    setStatusMessage(null);
    pauses.releaseExternal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Продолжает прогон после финализации: снимает чип ожидания и резолвит паузу.
   * Вызывается и по «Применить», и по «Закрыть» диалога; `continueRun` говорит,
   * что автор выбрал дописать главы плана в этом прогоне.
   */
  const resumeAfterFinale = useCallback((choice?: FinaleContinueChoice) => {
    pauses.setPendingFinale(null);
    setStatusMessage(null);
    pauses.releaseFinale(choice ?? { continueRun: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Ответ на паузу паспорта главы: прогон идёт дальше. `applied` — паспорт уже
   * в книге (его записал диалог), `apiForRun` — обещание собирать паспорт через
   * API до конца этого прогона.
   */
  const resumeChapterMeta = useCallback((choice: ChapterMetaChoice) => {
    pauses.setPendingChapterMeta(null);
    setStatusMessage(null);
    pauses.releaseChapterMeta(choice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Закрытие прогона: стор очищается, книга и журнал API остаются как есть.
   * Во время `stopping` закрывать уже можно: прогон не работает, а ждать
   * `finally` — заставлять автора смотреть на висящую полосу.
   */
  const closeRun = useCallback(() => {
    const state = useRunStore.getState();
    if (state.isRunning && !state.stopping) return;
    state.resetRun();
  }, []);

  /**
   * Ответ на паузу идей: выбор записывает сам прогон (он пишет книгу), здесь
   * только снимается ожидание. `passAll` — обещание до конца текущего прогона.
   */
  const resumeIdeas = useCallback((choice: IdeasChoice) => {
    pauses.setPendingIdeas(null);
    setStatusMessage(null);
    pauses.releaseIdeas(choice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Ответ на паузу плана: правка уже применена хуком паузы, здесь — снятие ожидания. */
  const resumePlan = useCallback((choice: PlanChoice) => {
    pauses.setPendingPlan(null);
    setStatusMessage(null);
    pauses.releasePlan(choice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Ответ на паузу замечаний: выбранный «паспорт правок» забирает прогон, здесь
   * только снимается ожидание. `passAll` — обещание до конца текущего прогона.
   */
  const resumeCritique = useCallback((choice: CritiqueChoice) => {
    pauses.setPendingCritique(null);
    setStatusMessage(null);
    pauses.releaseCritique(choice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Ответ на паузу оценки: согласие означает «считать дельту», отказ — без неё. */
  const resumeQualityGate = createResumeQualityGate(
    {
      setPendingQualityGate: pauses.setPendingQualityGate,
      releaseQualityGate: pauses.releaseQualityGate,
    },
    setStatusMessage
  );

  /**
   * Остановка прогона. Порядок важен: сначала флаг пауз, потом снятие ожиданий.
   * Иначе `stop()`, пришедший в зазор между `setPending*` и регистрацией
   * резолвера, оставлял цикл ждать вечно (`isRunning` = true, закрыть нельзя).
   *
   * `reason` — для остановки не автором, а сторожем лимита токенов: строка
   * статуса с числами («Остановлено по лимиту: 1.05 млн из 1 млн»). Второго
   * способа прекратить прогон не появляется — сторож зовёт этот же `stop()`.
   */
  const stop = useCallback((reason?: string) => {
    stopRef.current = true;
    stopReasonRef.current = reason ?? null;
    if (reason) setStatusMessage(reason);
    pauses.setStopped(true);
    useRunStore.getState().stopRun();
    pauses.clearAll();
    useApiStatsStore.getState().abortActiveRequest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // `setError` — действие zustand-стора, ссылка стабильна, поэтому в зависимостях.
  const clearError = useCallback(() => setError(null), [setError]);

  /**
   * Ставит прогон на паузу до ручного выполнения этапа: фиксирует этап для UI,
   * показывает статус и возвращает промис, который резолвит `resumeExternal()`
   * (или `stop()`). Никаких исключений — прогон переживает ручной этап.
   */
  const pauseForExternal = (
    stage: PipelineStage,
    chapterNumber: number,
    reason: PendingExternalStage['reason'] = 'manual',
    critiqueSummary?: string
  ): Promise<void> => {
    const info: PendingExternalStage = {
      stageId: stage.id,
      stageLabel: stage.label,
      chapterNumber,
      reason,
      // Пустая строка — тоже решение прогона («замечаний нет»), а не повод
      // подставить случайное состояние ручных агентов.
      ...(critiqueSummary !== undefined ? { critiqueSummary } : {}),
    };
    pauses.setPendingExternalStage(info);
    setStatusMessage(externalStageMessage(stage.label));
    return pauses.waitForExternal();
  };

  /**
   * Пауза перед ревизией: замечания analysis-этапов видит и отбирает автор.
   * `null` — прогон остановили, пока пауза висела.
   */
  const pauseForCritique = createPauseForCritique(
    {
      setPendingCritique: pauses.setPendingCritique,
      waitForCritique: pauses.waitForCritique,
    },
    setStatusMessage
  );

  const start = useCallback((options?: StartOptions) => {
    if (runningRef.current) return;
    // Отложенный ввод редактора (debounce 600 мс) — в книгу до чтения: иначе
    // прогон стартовал бы по тексту до последних набранных символов.
    flushPendingContent();
    const book = useBookStore.getState().currentBook;
    if (!book) {
      setError('Выберите книгу перед запуском непрерывной генерации.');
      return;
    }
    // Прогон принадлежит этой книге: смена открытой книги останавливает его,
    // иначе следующий этап записал бы текст в чужую книгу.
    const runBookId = book.id;

    // Состав прогона (этапы, глава старта, размер, канал) — в `continuousStartPlan`.
    // Сегмент сессии перекрывает выбор диалога: он и есть «куда уйдёт запуск».
    const resolved = resolveRunStart(book, useBookStore.getState().activeChapterId, {
      ...options,
      channel: sessionRunChannel(options?.channel),
    });
    if ('error' in resolved) {
      setError(resolved.error);
      return;
    }
    const {
      stages,
      startNumber,
      chaptersToGenerate,
      pauseBetweenChapters,
      channel: runChannel,
      chapterPlans,
      config,
    } = resolved.plan;
    const mode: GenerationMode =
      options?.mode ?? (config?.dependentMode ? 'dependent' : 'static');
    pauseBetweenChaptersRef.current = pauseBetweenChapters;
    // Цель книги фиксируем на старте: за неё не выходим ни главами цикла, ни
    // авто-продолжением после финализатора.
    targetChapterRef.current = resolveBookTargetChapter(book);

    // Готовые планы применяем заранее (для статичного сценария книги), но не
    // создаём главы сверх установленной цели.
    if (chapterPlans.length > 0) {
      const store = useBookStore.getState();
      for (const item of chapterPlans) {
        if (item.number < 1 || item.number > targetChapterRef.current) continue;
        const chapter =
          store.currentBook?.chapters.find(ch => ch.number === item.number) ||
          store.addChapter(`Глава ${item.number}`);
        if (chapter) store.updateChapterPlan(chapter.id, item.plan);
      }
    }

    runningRef.current = true;
    stopRef.current = false;
    // Причина прошлой остановки к новому прогону не относится.
    stopReasonRef.current = null;
    // Новый прогон снимает флаг остановки: ожидания снова ждут ответа автора.
    pauses.setStopped(false);
    firedFinalePhasesRef.current.clear();
    // Обещание «передавать все идеи» — на этот прогон: новый старт его сбрасывает.
    passAllIdeasRef.current = options?.passAllIdeas === true;
    // «Больше не спрашивать про замечания» — тоже только на этот прогон.
    passAllCritiqueRef.current = false;
    skipRevisionWhenCleanRef.current = options?.skipRevisionWhenClean === true;
    // Паспорт главы через API — решение на этот прогон, сбрасывается стартом.
    metaApiForRunRef.current = false;
    // Указание на прогон — тоже сессия: новый старт его заменяет (или снимает).
    useRunStore.getState().setRunDirective(options?.runDirective ?? null);
    // Жёсткий лимит токенов — этого прогона, не привычка устройства.
    useRunStore.getState().setRunTokenLimit(options?.stopTokens ?? null);
    planAskedRef.current.clear();
    // Живое число глав: план финала может его увеличить по ходу прогона, но
    // не дальше установленной цели книги.
    const maxRunChapters = Math.max(0, targetChapterRef.current - startNumber + 1);
    totalRef.current = Math.min(chaptersToGenerate, maxRunChapters);
    const initialChapters = createRunTimeline({
      startNumber,
      chaptersToGenerate: totalRef.current,
      stages,
    });
    pauses.clearAll();
    // Старт прогона: флаг, таймлайн и время начала — одним переходом стора.
    useRunStore.getState().beginRun(initialChapters, Date.now());

    // Последняя граница: прогон не должен висеть бесконечно из-за серии
    // ретраев/фолбэков. `stop` прерывает и активный запрос.
    const deadlineTimer = globalThis.setTimeout(() => {
      if (!runningRef.current) return;
      stop('Прогон остановлен по общему дедлайну 8 ч — проверьте журнал и продолжите вручную.');
    }, RUN_DEADLINE_MS);

    void (async () => {
      let completed = 0;
    // Прогресс главы без активного этапа: расчёт — в `continuousProgressStep`.
    const setChapterProgress = createChapterProgressReporter({
      setProgress,
      stepTotal: stages.length,
      totalChapters: () => totalRef.current,
      channel: runChannel,
      timeline: () => timelineRef.current,
      startedAt: () => startedAtRef.current,
    });

      let carry = '';
      try {
        for (let i = 0; i < totalRef.current; i++) {
          if (stopRef.current) break;

          // Книга прогона закрыта/заменена — не пишем в открытую чужую.
          const openedBook = useBookStore.getState().currentBook;
          if (!openedBook || openedBook.id !== runBookId) {
            pushRunEvent({
              kind: 'warning',
              text: 'Прогон остановлен: открыта другая книга.',
            });
            break;
          }

          const chapterNumber = startNumber + i;
          const chapterIndex = i + 1;
          // Жёсткая граница цели книги: даже если план финала или диалог
          // попытались растянуть прогон, лишняя глава не создаётся.
          if (chapterNumber > targetChapterRef.current) {
            pushRunEvent({
              kind: 'warning',
              text: `Прогон остановлен: глава ${chapterNumber} была бы сверх цели книги (${targetChapterRef.current}).`,
              chapterNumber,
            });
            break;
          }
          timelineRef.current = markChapterRunning(timelineRef.current, chapterNumber);
          setChapterProgress(chapterNumber, chapterIndex, completed);

          // Перед новой главой убеждаемся, что Библия вобрала всё написанное ранее
          // (в т.ч. готовые главы, если этап «Мир» не входит в пайплайн).
          await ensureBibleActualized(
            runChannel,
            setStatusMessage,
            getSessionChannel(),
            message => pushRunEvent({ kind: 'warning', text: message, chapterNumber })
          );
          if (stopRef.current) break;

          const chapter = ensureChapter(chapterNumber, runBookId);
          if (!chapter) throw new Error('Не удалось создать главу для генерации.');
          useBookStore.getState().setActiveChapter(chapter.id);

          // Идеи прошлой главы — перед планом этой. У первой главы прогона паузы
          // нет: идеи формирует только что написанный текст, выбирать ещё нечего.
          if (i > 0) {
            const outcome = await askIdeasForChapter({
              targetChapterNumber: chapterNumber,
              stages,
              passAll: passAllIdeasRef.current,
              stopped: () => stopRef.current,
              setPending: pauses.setPendingIdeas,
              setStatus: setStatusMessage,
              waitForChoice: pauses.waitForIdeas,
            });
            passAllIdeasRef.current = outcome.passAll;
            if (!outcome.proceed) break;
          }

          let result: Awaited<ReturnType<typeof runChapter>> | undefined;
          for (let attempt = 1; attempt <= MAX_CHAPTER_ATTEMPTS; attempt += 1) {
            try {
              result = await runChapter(
                chapterNumber,
                stages,
                mode,
                carry,
                runChannel,
                runBookId
              );
              break;
            } catch (error: unknown) {
              const message = errorMessage(error, '');
              if (
                stopRef.current ||
                isAbortError(message) ||
                !isTransientModelError(message) ||
                attempt === MAX_CHAPTER_ATTEMPTS
              ) {
                throw error;
              }
              pushRunEvent({
                kind: 'warning',
                text: `Модель недоступна (${message.slice(0, 120)}). Повтор главы ${chapterNumber} через 5 с, попытка ${attempt + 1}/${MAX_CHAPTER_ATTEMPTS}.`,
                chapterNumber,
              });
              setStatusMessage(
                `Модель недоступна — повтор главы ${chapterNumber} (${attempt + 1}/${MAX_CHAPTER_ATTEMPTS})`
              );
              // Пауза просыпается по «Стоп»: остановка не ждёт 5 секунд.
              await pauseBeforeChapterRetry(5_000, () => stopRef.current);
              if (stopRef.current) break;
            }
          }
          if (!result) break;
          if (result.stopped) break;
          carry = result.carry;

          completed++;
          setChapterProgress(chapterNumber, chapterIndex, completed);

          // Контур финализации — ПОСЛЕ текста главы: финализатор и аудитор видят
          // книгу, которая уже написана (см. `continuousFinaleContour`).
          const finale = await runFinaleContour({
            chapterNumber,
            chaptersDone: completed,
            fired: firedFinalePhasesRef.current,
            setPendingFinale: pauses.setPendingFinale,
            setStatus: setStatusMessage,
            waitForFinale: pauses.waitForFinale,
            stopped: () => stopRef.current,
          });
          if (finale.stopped) break;
          // «План добавил главы»: прогон растягивается на них в этом же прогоне,
          // но не больше `MAX_RUN_CHAPTERS` всего и не дальше цели книги.
          if (finale.continueChapters > 0) {
            const previousTotal = totalRef.current;
            const maxTotalByTarget = Math.max(0, targetChapterRef.current - startNumber + 1);
            const desiredTotal = Math.max(
              previousTotal,
              Math.min(MAX_RUN_CHAPTERS, i + 1 + finale.continueChapters)
            );
            const nextTotal = Math.min(desiredTotal, maxTotalByTarget);
            if (desiredTotal > nextTotal) {
              pushRunEvent({
                kind: 'warning',
                text: `Прогон не выходит за цель книги (${targetChapterRef.current}): добавленные финализатором главы сверх цели не создаются.`,
                chapterNumber,
              });
            }
            totalRef.current = nextTotal;
            if (nextTotal > previousTotal) {
              timelineRef.current = extendRunTimeline(timelineRef.current, {
                startNumber: startNumber + previousTotal,
                chapters: nextTotal - previousTotal,
                stages,
              });
            }
            setChapterProgress(chapterNumber, chapterIndex, completed);
          }

          const isLast = i === totalRef.current - 1;
          if (pauseBetweenChaptersRef.current && !isLast && !stopRef.current) {
            setStatusMessage(
              `Глава ${chapterNumber} готова. Проверьте текст и нажмите «Продолжить».`
            );
            pauses.setAwaitingContinue(true);
            await pauses.waitForContinue();
            setStatusMessage(null);
          }
        }

        if (!stopRef.current) {
          setStatusMessage(`Готово: обработано глав — ${completed}.`);
        }
      } catch (e: unknown) {
        if (isAbortError(errorMessage(e, ''))) {
          // Причина остановки уже записана сторожем (`stop(reason)`) — не
          // переписываем её на «остановлено автором».
          setStatusMessage(
            stopReasonRef.current ?? `Остановлено автором · ${chaptersWord(completed)} обработано.`
          );
        } else {
          const message = errorMessage(e, 'Ошибка непрерывной генерации');
          setError(
            isTransientModelError(message)
              ? `Локальный сервер модели недоступен. Запустите его и нажмите «Продолжить». Причина: ${message}`
              : message
          );
        }
      } finally {
        globalThis.clearTimeout(deadlineTimer);
        runningRef.current = false;
        setIsRunning(false);
        // Прогон действительно завершён: «останавливаюсь» больше не актуально.
        setStopping(false);
        pauses.setAwaitingContinue(false);
        // Конец сессии генерации — значимая точка: кольцевая копия рукописи
        // фиксирует состояние сразу после прогона, а не только по главам.
        void captureMirrorBackup(book.id, 'run-finished');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function runChapter(
    chapterNumber: number,
    stages: PipelineStage[],
    mode: GenerationMode,
    initialCarry: string,
    runChannel: GenerationChannel,
    runBookId: string
  ): Promise<{ stopped: boolean; carry: string }> {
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
          setPending: pauses.setPendingPlan,
          setStatus: setStatusMessage,
          waitForChoice: pauses.waitForPlan,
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
        setPending: pauses.setPendingChapterMeta,
        waitForChoice: pauses.waitForChapterMeta,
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

  return {
    isRunning,
    isStopping,
    progress,
    awaitingContinue,
    statusMessage,
    error,
    pendingExternalStage,
    resumeExternal,
    pendingFinale,
    resumeAfterFinale,
    pendingChapterMeta,
    resumeChapterMeta,
    pendingIdeas,
    resumeIdeas,
    pendingPlan,
    resumePlan,
    pendingCritique,
    resumeCritique,
    pendingQualityGate,
    resumeQualityGate,
    chapterInsights,
    start,
    continueRun,
    stop,
    closeRun,
    clearError,
  };
}
