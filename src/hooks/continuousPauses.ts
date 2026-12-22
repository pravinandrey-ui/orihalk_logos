/**
 * Паузы непрерывного прогона.
 *
 * Прогон не рвётся на ручном решении: он **ждёт**. «Ждать» — это состояние для
 * UI (`pendingExternalStage`, `pendingFinale`, `pendingIdeas`, `awaitingContinue`)
 * плюс резолвер промиса, который снимает либо ответ пользователя, либо `stop()`.
 *
 * Вынесено из `useContinuousGeneration` отдельным хуком: хук прогона стоит в
 * бюджете файла и там живёт только цикл по главам. Здесь только «кто ждёт и
 * почему», а типы и тексты пауз — рядом, в `continuousPauseTypes.ts`. Реэкспорт
 * ниже держит прежние импорты потребителей.
 */
import { useCallback, useRef, useState } from 'react';
import { useRunStore } from '../stores/useRunStore';
import type {
  ChapterMetaChoice,
  CritiqueChoice,
  FinaleContinueChoice,
  IdeasChoice,
  PendingChapterMeta,
  PendingCritique,
  PendingExternalStage,
  PendingFinale,
  PendingIdeas,
  PendingPlan,
  PendingQualityGate,
  PlanChoice,
} from './continuousPauseTypes';

export * from './continuousPauseTypes';

interface ContinuousPauses {
  awaitingContinue: boolean;
  pendingExternalStage: PendingExternalStage | null;
  pendingFinale: PendingFinale | null;
  pendingChapterMeta: PendingChapterMeta | null;
  pendingIdeas: PendingIdeas | null;
  /** Пауза «план главы перед прозой»: план можно поправить до написания текста. */
  pendingPlan: PendingPlan | null;
  pendingCritique: PendingCritique | null;
  pendingQualityGate: PendingQualityGate | null;
  setAwaitingContinue: (value: boolean) => void;
  /**
   * Флаг «прогон остановлен». Ставится `stop()` до снятия пауз и снимается
   * `start()`: ожидание, зарегистрированное уже после остановки, обязано
   * резолвиться сразу, иначе цикл повиснет навсегда.
   */
  setStopped: (value: boolean) => void;
  setPendingChapterMeta: (info: PendingChapterMeta | null) => void;
  /** `null` — прогон остановили, пока пауза висела. */
  waitForChapterMeta: () => Promise<ChapterMetaChoice | null>;
  releaseChapterMeta: (choice: ChapterMetaChoice | null) => void;
  setPendingExternalStage: (info: PendingExternalStage | null) => void;
  setPendingFinale: (info: PendingFinale | null) => void;
  setPendingIdeas: (info: PendingIdeas | null) => void;
  setPendingPlan: (info: PendingPlan | null) => void;
  setPendingCritique: (info: PendingCritique | null) => void;
  setPendingQualityGate: (info: PendingQualityGate | null) => void;
  /** Промисы ожидания: резолвятся соответствующим `release*` или `stop()`. */
  waitForContinue: () => Promise<void>;
  waitForExternal: () => Promise<void>;
  /** `null` — прогон остановили, пока пауза висела. */
  waitForFinale: () => Promise<FinaleContinueChoice | null>;
  /** `null` — прогон остановили, пока пауза висела. */
  waitForIdeas: () => Promise<IdeasChoice | null>;
  /** `null` — прогон остановили, пока пауза висела. */
  waitForPlan: () => Promise<PlanChoice | null>;
  /** `null` — прогон остановлен, а не «ничего не выбрано» (это пустой бриф). */
  waitForCritique: () => Promise<CritiqueChoice | null>;
  /** `null` — прогон остановлен, а не «автор отказался от оценки». */
  waitForQualityGate: () => Promise<boolean | null>;
  releaseContinue: () => void;
  releaseExternal: () => void;
  releaseFinale: (choice: FinaleContinueChoice | null) => void;
  /** `null` — прогон остановлен, а не «ничего не выбрано» (это пустой список). */
  releaseIdeas: (choice: IdeasChoice | null) => void;
  releasePlan: (choice: PlanChoice | null) => void;
  releaseCritique: (choice: CritiqueChoice | null) => void;
  releaseQualityGate: (assess: boolean | null) => void;
  /**
   * Снять все паузы разом: старт нового прогона и `stop()` не оставляют
   * ни висящего чипа, ни неразрешённого промиса. Одно место на все пять пауз.
   */
  clearAll: () => void;
}

export function useContinuousPauses(): ContinuousPauses {
  const [awaitingContinue, setAwaitingContinue] = useState(false);
  const [pendingExternalStage, setPendingExternalStage] = useState<PendingExternalStage | null>(null);
  const [pendingFinale, setPendingFinale] = useState<PendingFinale | null>(null);
  const [pendingIdeas, setPendingIdeas] = useState<PendingIdeas | null>(null);
  const [pendingPlan, setPendingPlan] = useState<PendingPlan | null>(null);
  const [pendingCritique, setPendingCritique] = useState<PendingCritique | null>(null);
  const [pendingQualityGate, setPendingQualityGate] = useState<PendingQualityGate | null>(null);
  const [pendingChapterMeta, setPendingChapterMeta] = useState<PendingChapterMeta | null>(null);

  // Пауза — событие журнала: она требует решения, поэтому её видно и в журнале,
  // и в заголовке вкладки, и (при скрытой вкладке) в браузерном уведомлении.
  // Пишется здесь, а не в цикле прогона: все паузы проходят через этот хук.
  const pushRunEvent = useRunStore(state => state.pushRunEvent);
  const notifyPause = useCallback(
    (text: string, chapterNumber?: number) =>
      pushRunEvent({ kind: 'pause', text, ...(chapterNumber !== undefined ? { chapterNumber } : {}) }),
    [pushRunEvent]
  );

  // «Остановлено» — флаг, а не отсутствие резолвера: между `stop()` и
  // регистрацией ожидания есть зазор, и без флага промис некому разрешить.
  // Флаг переживает `clearAll` (она снимает паузы, но не решение автора).
  const stoppedRef = useRef(false);
  const setStopped = useCallback((value: boolean) => {
    stoppedRef.current = value;
  }, []);

  const continueResolver = useRef<(() => void) | null>(null);
  const externalResolver = useRef<(() => void) | null>(null);
  const finaleResolver = useRef<((choice: FinaleContinueChoice | null) => void) | null>(null);
  const chapterMetaResolver = useRef<((choice: ChapterMetaChoice | null) => void) | null>(null);
  const ideasResolver = useRef<((choice: IdeasChoice | null) => void) | null>(null);
  const planResolver = useRef<((choice: PlanChoice | null) => void) | null>(null);
  const critiqueResolver = useRef<((choice: CritiqueChoice | null) => void) | null>(null);
  const qualityGateResolver = useRef<((assess: boolean | null) => void) | null>(null);

  // Каждое ожидание сначала смотрит на флаг: `stop()` мог случиться до того,
  // как цикл успел зарегистрировать резолвер. Тогда промис резолвится сразу
  // «остановлено», и прогон заканчивается, а не висит в `isRunning`.
  const waitForContinue = useCallback(() =>
    stoppedRef.current
      ? Promise.resolve()
      : new Promise<void>(resolve => {
          continueResolver.current = resolve;
        }),
  []);

  const waitForExternal = useCallback(() =>
    stoppedRef.current
      ? Promise.resolve()
      : new Promise<void>(resolve => {
          externalResolver.current = resolve;
        }),
  []);

  const waitForFinale = useCallback(() =>
    stoppedRef.current
      ? Promise.resolve(null)
      : new Promise<FinaleContinueChoice | null>(resolve => {
          finaleResolver.current = resolve;
        }),
  []);

  const waitForChapterMeta = useCallback(() =>
    stoppedRef.current
      ? Promise.resolve(null)
      : new Promise<ChapterMetaChoice | null>(resolve => {
          chapterMetaResolver.current = resolve;
        }),
  []);

  const waitForIdeas = useCallback(() =>
    stoppedRef.current
      ? Promise.resolve(null)
      : new Promise<IdeasChoice | null>(resolve => {
          ideasResolver.current = resolve;
        }),
  []);

  const waitForPlan = useCallback(() =>
    stoppedRef.current
      ? Promise.resolve(null)
      : new Promise<PlanChoice | null>(resolve => {
          planResolver.current = resolve;
        }),
  []);

  const waitForCritique = useCallback(() =>
    stoppedRef.current
      ? Promise.resolve(null)
      : new Promise<CritiqueChoice | null>(resolve => {
          critiqueResolver.current = resolve;
        }),
  []);

  const waitForQualityGate = useCallback(() =>
    stoppedRef.current
      ? Promise.resolve(null)
      : new Promise<boolean | null>(resolve => {
          qualityGateResolver.current = resolve;
        }),
  []);

  /** Снятие паузы подтверждения: резолвер мог быть уже снят `stop()`/кнопкой. */
  const releaseContinue = useCallback(() => {
    const resolve = continueResolver.current;
    continueResolver.current = null;
    resolve?.();
  }, []);

  /** Снимает паузу на внешнем этапе (резолвер мог быть уже снят `stop()`). */
  const releaseExternal = useCallback(() => {
    const resolve = externalResolver.current;
    externalResolver.current = null;
    resolve?.();
  }, []);

  /** Снимает паузу на финализации: `null` означает «прогон остановлен». */
  const releaseFinale = useCallback((choice: FinaleContinueChoice | null) => {
    const resolve = finaleResolver.current;
    finaleResolver.current = null;
    resolve?.(choice);
  }, []);

  /** Снимает паузу паспорта главы: `null` означает «прогон остановлен». */
  const releaseChapterMeta = useCallback((choice: ChapterMetaChoice | null) => {
    const resolve = chapterMetaResolver.current;
    chapterMetaResolver.current = null;
    resolve?.(choice);
  }, []);

  /** Снимает паузу идей: `null` означает «прогон остановлен», а не выбор. */
  const releaseIdeas = useCallback((choice: IdeasChoice | null) => {
    const resolve = ideasResolver.current;
    ideasResolver.current = null;
    resolve?.(choice);
  }, []);

  /** Снимает паузу плана: `null` означает «прогон остановлен», а не пустой план. */
  const releasePlan = useCallback((choice: PlanChoice | null) => {
    const resolve = planResolver.current;
    planResolver.current = null;
    resolve?.(choice);
  }, []);

  /** Снимает паузу замечаний: `null` означает «прогон остановлен», а не выбор. */
  const releaseCritique = useCallback((choice: CritiqueChoice | null) => {
    const resolve = critiqueResolver.current;
    critiqueResolver.current = null;
    resolve?.(choice);
  }, []);

  /** Снимает паузу оценки: `null` — прогон остановлен, `false` — автор отказался. */
  const releaseQualityGate = useCallback((assess: boolean | null) => {
    const resolve = qualityGateResolver.current;
    qualityGateResolver.current = null;
    resolve?.(assess);
  }, []);

  /** Сброс всех пауз: чипы снимаются, промисы получают «прогон остановлен». */
  const clearAll = useCallback(() => {
    setAwaitingContinue(false);
    setPendingExternalStage(null);
    setPendingFinale(null);
    setPendingChapterMeta(null);
    setPendingIdeas(null);
    setPendingPlan(null);
    setPendingCritique(null);
    setPendingQualityGate(null);
    releaseContinue();
    releaseExternal();
    releaseFinale(null);
    releaseChapterMeta(null);
    releaseIdeas(null);
    releasePlan(null);
    releaseCritique(null);
    releaseQualityGate(null);
  }, [
    releaseContinue,
    releaseExternal,
    releaseFinale,
    releaseChapterMeta,
    releaseIdeas,
    releasePlan,
    releaseCritique,
    releaseQualityGate,
  ]);

  // Обёртки-сеттеры: то же состояние плюс событие журнала. Сигнатуры прежние,
  // поэтому прогон и диалоги не знают, что журнал вообще существует.
  const setAwaitingContinueWithEvent = useCallback(
    (value: boolean) => {
      setAwaitingContinue(value);
      if (value) notifyPause('Глава готова — ждёт подтверждения');
    },
    [notifyPause]
  );

  const setExternalWithEvent = useCallback(
    (info: PendingExternalStage | null) => {
      setPendingExternalStage(info);
      if (info) {
        notifyPause(`Ждёт внешний чат: ${info.stageLabel}`, info.chapterNumber);
      }
    },
    [notifyPause]
  );

  const setFinaleWithEvent = useCallback(
    (info: PendingFinale | null) => {
      setPendingFinale(info);
      if (info) notifyPause('Нужен план финала', info.chapterNumber);
    },
    [notifyPause]
  );

  const setIdeasWithEvent = useCallback(
    (info: PendingIdeas | null) => {
      setPendingIdeas(info);
      if (info) notifyPause(`Идеи → глава ${info.targetChapterNumber}`, info.sourceChapterNumber);
    },
    [notifyPause]
  );

  const setPlanWithEvent = useCallback(
    (info: PendingPlan | null) => {
      setPendingPlan(info);
      if (info) notifyPause(`План главы ${info.chapterNumber} готов`, info.chapterNumber);
    },
    [notifyPause]
  );

  const setCritiqueWithEvent = useCallback(
    (info: PendingCritique | null) => {
      setPendingCritique(info);
      if (info) notifyPause(`Замечания к главе ${info.chapterNumber} → ревизия`, info.chapterNumber);
    },
    [notifyPause]
  );

  const setQualityGateWithEvent = useCallback(
    (info: PendingQualityGate | null) => {
      setPendingQualityGate(info);
      if (info) notifyPause(`Оценка ревизии · глава ${info.chapterNumber}`, info.chapterNumber);
    },
    [notifyPause]
  );

  const setChapterMetaWithEvent = useCallback(
    (info: PendingChapterMeta | null) => {
      setPendingChapterMeta(info);
      if (info) notifyPause(`Ждёт паспорт главы ${info.chapterNumber}`, info.chapterNumber);
    },
    [notifyPause]
  );

  return {
    awaitingContinue,
    pendingExternalStage,
    pendingFinale,
    pendingChapterMeta,
    pendingIdeas,
    pendingPlan,
    pendingCritique,
    pendingQualityGate,
    setAwaitingContinue: setAwaitingContinueWithEvent,
    setPendingExternalStage: setExternalWithEvent,
    setPendingFinale: setFinaleWithEvent,
    setPendingChapterMeta: setChapterMetaWithEvent,
    setStopped,
    waitForChapterMeta,
    releaseChapterMeta,
    setPendingIdeas: setIdeasWithEvent,
    setPendingPlan: setPlanWithEvent,
    setPendingCritique: setCritiqueWithEvent,
    waitForContinue,
    waitForExternal,
    waitForFinale,
    waitForIdeas,
    waitForPlan,
    waitForCritique,
    waitForQualityGate,
    setPendingQualityGate: setQualityGateWithEvent,
    releaseContinue,
    releaseExternal,
    releaseFinale,
    releaseIdeas,
    releasePlan,
    releaseCritique,
    releaseQualityGate,
    clearAll,
  };
}
