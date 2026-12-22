import { useCallback, useMemo, useRef } from 'react';
import { useBookStore } from '../stores/useBookStore';
import { useRunStore, pushRunEvent } from '../stores/useRunStore';
import type { ChapterInsights, ContinuousProgress } from '../stores/useRunStore';
import { useApiStatsStore } from '../stores/useApiStatsStore';
import { GenerationChannel } from '../types/book';
import type { GenerationMode } from './continuousRunMode';
import { PipelineStage } from '../types/pipeline';
import { getSessionChannel } from '../utils/launchChannel';
import { isAbortError } from './continuousBibleGuard';
import { ensureBibleActualized, ensureChapter } from './continuousChapterPrep';
import { captureMirrorBackup } from './useAutoMirror';
import { errorMessage } from '../utils/jsonValue';
import { flushPendingContent } from '../utils/pendingEdits';
import { askIdeasForChapter } from './continuousIdeas';
import { runFinaleContour } from './continuousFinaleContour';
import { MAX_RUN_CHAPTERS } from './continuousFinaleContinue';
import {
  createRunTimeline,
  extendRunTimeline,
  markChapterRunning,
} from './continuousRunTimeline';
import { createChapterProgressReporter } from './continuousProgressStep';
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
import { createPauseForCritique } from './continuousCritiquePause';
import { runChapterInRun, type ChapterRunContext } from './continuousChapterRun';
import { createRequestQualityGate, createResumeQualityGate } from './continuousQualityGate';
import { resolveBookTargetChapter, resolveRunStart } from './continuousStartPlan';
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
  const {
    awaitingContinue,
    pendingExternalStage,
    pendingFinale,
    pendingChapterMeta,
    pendingIdeas,
    pendingPlan,
    pendingCritique,
    pendingQualityGate,
    setAwaitingContinue,
    setPendingExternalStage,
    setPendingFinale,
    setPendingChapterMeta,
    setPendingIdeas,
    setPendingPlan,
    setPendingCritique,
    setPendingQualityGate,
    setStopped,
    waitForChapterMeta,
    waitForContinue,
    waitForExternal,
    waitForFinale,
    waitForIdeas,
    waitForPlan,
    waitForCritique,
    waitForQualityGate,
    releaseChapterMeta,
    releaseContinue,
    releaseExternal,
    releaseFinale,
    releaseIdeas,
    releasePlan,
    releaseCritique,
    releaseQualityGate,
    clearAll,
  } = useContinuousPauses();
  // Согласие на оценку ревизии: пауза вместо скрытого расхода ключа.
  const qualityGate = createRequestQualityGate(
    {
      setPendingQualityGate: setPendingQualityGate,
      waitForQualityGate: waitForQualityGate,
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
  const timelineRef = useMemo(
    () => ({
      get current() {
        return useRunStore.getState().timeline;
      },
      set current(timeline) {
        useRunStore.getState().setTimeline(timeline);
      },
    }),
    []
  );
  const startedAtRef = useMemo(
    () => ({
      get current() {
        return useRunStore.getState().startedAt;
      },
    }),
    []
  );
  const runChapterRef = useRef<
    (
      chapterNumber: number,
      stages: PipelineStage[],
      mode: GenerationMode,
      initialCarry: string,
      runChannel: GenerationChannel,
      runBookId: string
    ) => Promise<{ stopped: boolean; carry: string }>
  >(async () => ({ stopped: true, carry: '' }));

  const continueRun = useCallback((disableFurtherPauses?: boolean) => {
    if (disableFurtherPauses) pauseBetweenChaptersRef.current = false;
    setAwaitingContinue(false);
    releaseContinue();
  }, [releaseContinue, setAwaitingContinue]);

  /**
   * Продолжает прогон после ручного применения ответа внешнего чата: снимает
   * маркер ожидания и резолвит паузу. Вызывается из `WritingWorkspace` после
   * записи результата в книгу.
   */
  const resumeExternal = useCallback(() => {
    setPendingExternalStage(null);
    setStatusMessage(null);
    releaseExternal();
  }, [releaseExternal, setPendingExternalStage, setStatusMessage]);

  /**
   * Продолжает прогон после финализации: снимает чип ожидания и резолвит паузу.
   * Вызывается и по «Применить», и по «Закрыть» диалога; `continueRun` говорит,
   * что автор выбрал дописать главы плана в этом прогоне.
   */
  const resumeAfterFinale = useCallback((choice?: FinaleContinueChoice) => {
    setPendingFinale(null);
    setStatusMessage(null);
    releaseFinale(choice ?? { continueRun: false });
  }, [releaseFinale, setPendingFinale, setStatusMessage]);

  /**
   * Ответ на паузу паспорта главы: прогон идёт дальше. `applied` — паспорт уже
   * в книге (его записал диалог), `apiForRun` — обещание собирать паспорт через
   * API до конца этого прогона.
   */
  const resumeChapterMeta = useCallback((choice: ChapterMetaChoice) => {
    setPendingChapterMeta(null);
    setStatusMessage(null);
    releaseChapterMeta(choice);
  }, [releaseChapterMeta, setPendingChapterMeta, setStatusMessage]);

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
    setPendingIdeas(null);
    setStatusMessage(null);
    releaseIdeas(choice);
  }, [releaseIdeas, setPendingIdeas, setStatusMessage]);

  /** Ответ на паузу плана: правка уже применена хуком паузы, здесь — снятие ожидания. */
  const resumePlan = useCallback((choice: PlanChoice) => {
    setPendingPlan(null);
    setStatusMessage(null);
    releasePlan(choice);
  }, [releasePlan, setPendingPlan, setStatusMessage]);

  /**
   * Ответ на паузу замечаний: выбранный «паспорт правок» забирает прогон, здесь
   * только снимается ожидание. `passAll` — обещание до конца текущего прогона.
   */
  const resumeCritique = useCallback((choice: CritiqueChoice) => {
    setPendingCritique(null);
    setStatusMessage(null);
    releaseCritique(choice);
  }, [releaseCritique, setPendingCritique, setStatusMessage]);

  /** Ответ на паузу оценки: согласие означает «считать дельту», отказ — без неё. */
  const resumeQualityGate = createResumeQualityGate(
    {
      setPendingQualityGate: setPendingQualityGate,
      releaseQualityGate: releaseQualityGate,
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
    setStopped(true);
    useRunStore.getState().stopRun();
    clearAll();
    useApiStatsStore.getState().abortActiveRequest();
  }, [clearAll, setStatusMessage, setStopped]);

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
    setPendingExternalStage(info);
    setStatusMessage(externalStageMessage(stage.label));
    return waitForExternal();
  };

  /**
   * Пауза перед ревизией: замечания analysis-этапов видит и отбирает автор.
   * `null` — прогон остановили, пока пауза висела.
   */
  const pauseForCritique = createPauseForCritique(
    {
      setPendingCritique: setPendingCritique,
      waitForCritique: waitForCritique,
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
    setStopped(false);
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
    clearAll();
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
              setPending: setPendingIdeas,
              setStatus: setStatusMessage,
              waitForChoice: waitForIdeas,
            });
            passAllIdeasRef.current = outcome.passAll;
            if (!outcome.proceed) break;
          }

          let result: Awaited<ReturnType<typeof runChapterInRun>> | undefined;
          for (let attempt = 1; attempt <= MAX_CHAPTER_ATTEMPTS; attempt += 1) {
            try {
              result = await runChapterRef.current(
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
            setPendingFinale: setPendingFinale,
            setStatus: setStatusMessage,
            waitForFinale: waitForFinale,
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
            setAwaitingContinue(true);
            await waitForContinue();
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
        setAwaitingContinue(false);
        // Конец сессии генерации — значимая точка: кольцевая копия рукописи
        // фиксирует состояние сразу после прогона, а не только по главам.
        void captureMirrorBackup(book.id, 'run-finished');
      }
    })();
  }, [
    clearAll,
    setAwaitingContinue,
    setError,
    setIsRunning,
    setPendingFinale,
    setPendingIdeas,
    setProgress,
    setStatusMessage,
    setStopped,
    setStopping,
    startedAtRef,
    stop,
    timelineRef,
    waitForContinue,
    waitForFinale,
    waitForIdeas,
  ]);

  const chapterRunContext: ChapterRunContext = {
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
  };
  runChapterRef.current = (chapterNumber, stages, mode, initialCarry, runChannel, runBookId) =>
    runChapterInRun(
      chapterRunContext,
      chapterNumber,
      stages,
      mode,
      initialCarry,
      runChannel,
      runBookId
    );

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
