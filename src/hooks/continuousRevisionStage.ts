/**
 * Этап «Ревизия» непрерывного прогона.
 *
 * Вынесен из `useContinuousGeneration`, чтобы хук не рос: здесь живёт вся
 * воронка «паспорт правок → оценка до → ревизия → гейт качества → повтор мира».
 * Логика не изменилась — изменилось только место.
 */

import { Book, Chapter } from '../types/book';
import { PipelineStage } from '../types/pipeline';
import { CritiqueResult } from '../types/agent';
import { useBookStore } from '../stores/useBookStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { runCritic, runReviser, StageOutput } from '../agents/runner';
import { chapterAnalysisFromCritique, qualityDelta } from '../utils/quality';
import { markStageCompleted, recordAgentRun } from '../utils/runTelemetry';
import { resolveCallRoute, resolveStageModelRoute } from '../utils/stageModelRouting';
import { gateConsentAllowsAssessment } from '../utils/gateConsent';
import {
  AnalysisResult,
  buildRevisionBriefFromAnalyses,
  tryParseCritique,
} from '../utils/revisionBrief';
import { buildRevisionSummary, RevisionBrief } from '../types/revision';
import { hasStyleFeedback } from '../utils/styleFeedback';
import { describeRevisionSkip, shouldSkipRevision } from './continuousRevisionSkip';
import { useRunStore, pushRunEvent } from '../stores/useRunStore';
import { buildRevisionDiff } from '../utils/revisionDiff';
import { guardChapterMarkupBeforeWrite } from '../utils/imageMarkerGuard';
import { MAX_PATCHES } from '../utils/patchApplier';
import { acceptRevision } from '../utils/revisionAccept';

export interface RevisionStageDeps {
  /**
   * Книга **в момент вызова**, а не снимок: аналитика перед ревизией могла
   * дописать провенанс и замечания, а снимок увёл бы ревизора на старый текст
   * и старую Библию.
   */
  readBook: () => Book | null | undefined;
  chapter: Chapter;
  chapterNumber: number;
  /** Накопленные результаты analysis-этапов этой главы. */
  analysisResults: AnalysisResult[];
  append: (chunk: string) => void;
  setStep: (stage: PipelineStage) => void;
  stopRef: { current: boolean };
  /** Глава была написана до старта прогона: ревизию не запускаем. */
  hadContentAtStart: boolean;
  isExternalForRun: (stage: PipelineStage) => boolean;
  waitForManualStage: (stage: PipelineStage) => Promise<boolean>;
  runStageHere: (stage: PipelineStage, withTokens?: boolean) => Promise<StageOutput | null>;
  /** Текст изменился — повторить «Мир», если он в этой главе уже выполнялся. */
  rerunWorldIfApplied: () => Promise<void>;
  /**
   * Выбранный автором «паспорт правок» (пауза «замечания → ревизия`). Не задан —
   * в ревизию идут все замечания analysis-этапов, как раньше.
   */
  brief?: RevisionBrief;
  /**
   * Галочка «Пропускать ревизию, если замечаний нет» на этот прогон. Без неё
   * ревизия выполняется всегда — «тихого» пропуска по одной лишь оценке больше
   * нет.
   */
  skipRevisionWhenClean: boolean;
  /** Строка монитора прогона (в т.ч. «Ревизия пропущена: …»). */
  setStatus: (text: string | null) => void;
  /**
   * Согласие на оценку «до/после»: `false` — автор отказался (или в сессии
   * запомнено «не оценивать»), ревизия применяется без вызовов Критика.
   */
  requestQualityGate: (calls: number) => Promise<boolean>;
}

/** @returns `stopped: true`, если прогон нужно прервать. */
export async function runRevisionStage(
  stage: PipelineStage,
  deps: RevisionStageDeps
): Promise<{ stopped: boolean }> {
  const {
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
    brief,
    skipRevisionWhenClean,
    setStatus,
    requestQualityGate,
  } = deps;

  if (!chapter.content?.trim()) return { stopped: false };
  // Готовый текст не переписываем: ревизия — только для свеженаписанных глав.
  if (hadContentAtStart) return { stopped: false };

  // Своего агента на этапе ревизии запускаем как есть.
  if (stage.agentId !== 'reviser') {
    setStep(stage);
    const result = await runStageHere(stage, true);
    if (!result) return { stopped: stopRef.current };
    if (result.kind === 'revision' && result.prose) {
      // «До» — та версия текста, которую заменяем сейчас, а не снимок аргументов.
      const before = readBook()?.chapters.find(item => item.id === chapter.id)?.content ?? '';
      // Та же проверка, что у штатной ревизии: пустой ответ и резкое ужатие
      // главы не пишем молча — иначе свой агент мог бы стереть текст.
      const verdict = acceptRevision({
        original: before,
        revised: result.prose,
        aborted: false,
        parsedAsPatches: true,
      });
      if (verdict.decision !== 'apply') {
        pushRunEvent({
          kind: 'warning',
          text: `${verdict.message} · глава ${chapterNumber}`,
          chapterNumber,
        });
        return { stopped: false };
      }
      // Пока модель работала, автор мог сохранить новую правку. Писать поверх
      // неё нельзя: текст, к которому относится ревизия, уже не тот.
      const freshBeforeWrite = readBook()?.chapters.find(item => item.id === chapter.id)?.content ?? '';
      if (freshBeforeWrite !== before) {
        useRunStore.getState().setLastPatches(null);
        pushRunEvent({
          kind: 'warning',
          text: `Текст главы изменился во время ревизии — правка не применена · глава ${chapterNumber}`,
          chapterNumber,
        });
        return { stopped: false };
      }
      // Маркеры иллюстраций/сносок — не то, что модель вправе вычистить: если
      // ответ их потерял, текст не пишем вообще (иначе потеря уже случилась).
      if (guardChapterMarkupBeforeWrite(before, result.prose, stage.label)) {
        pushRunEvent({
          kind: 'warning',
          text: `Ревизия потеряла маркеры главы — правка не применена · глава ${chapterNumber}`,
          chapterNumber,
        });
        return { stopped: false };
      }
      useBookStore
        .getState()
        .updateChapterContent(chapter.id, result.prose, true, `Ревизия (пайплайн): глава ${chapterNumber}`);
      await rerunWorldIfApplied();
    }
    return { stopped: false };
  }

  // Мастер ревизии вызывается напрямую (ревизия + критик), поэтому канал
  // проверяем здесь: под «Внешним чатом» API не трогаем вообще.
  if (isExternalForRun(stage)) {
    return { stopped: await waitForManualStage(stage) };
  }

  // «Паспорт правок»: выбор автора важнее автоматического «всё подряд»; если
  // выбора не было — берём все analysis-этапы (критик + бета + непрерывность).
  const effectiveBrief = brief ?? buildRevisionBriefFromAnalyses(analysisResults);
  const summary = buildRevisionSummary(effectiveBrief);
  // Оценка «до» — только из уже отработавшего этапа «Критика». Скрытого вызова
  // Критика здесь больше нет: при внешнем канале это был расход ключа за спиной
  // автора. Нет оценки — `null`, и ревизия выполняется как обычно.
  const critiqueText =
    [...analysisResults].reverse().find(result => result.agentId === 'critic')?.text ?? '';
  const beforeCritique: CritiqueResult | null = tryParseCritique(critiqueText);

  // Единственное правило пропуска: галочка автора + пустой паспорт правок +
  // оценка не ниже порога (`continuousRevisionSkip`).
  if (
    shouldSkipRevision({
      brief: effectiveBrief,
      critique: beforeCritique,
      enabled: skipRevisionWhenClean,
      // Метки автора паспортом не едут — проверяем их отдельно, иначе «замечаний
      // нет» пропустило бы правку по замечаниям.
      hasAuthorNotes: hasStyleFeedback(chapter.styleFeedback),
    })
  ) {
    setStatus(
      `${describeRevisionSkip({ brief: effectiveBrief, critique: beforeCritique })} · глава ${chapterNumber}`
    );
    return { stopped: false };
  }

  setStep(stage);
  // Прошлый факт правок к этой главе больше не актуален: иначе подсветка висела
  // бы на тексте, которого ревизия не касалась.
  useRunStore.getState().setLastPatches(null);
  // Книга и текст целевой главы читаются **одной** точкой прямо перед вызовом:
  // пауза «замечания → ревизия» могла занять минуты, и автор за это время правил
  // текст. Снимок `chapter` (аргумент) годится только для ранних проверок — из
  // него ревизор получил бы устаревший текст, а `guardChapterMarkup` сравнивал бы
  // правку с версией, которой уже нет.
  const book = readBook();
  if (!book) return { stopped: false };
  const target = book.chapters.find(item => item.id === chapter.id);
  if (!target?.content?.trim()) return { stopped: false };
  const contentBeforeRevision = target.content;
  // Маршрут этапа важнее маршрута «по агенту»: headless-ревизия больше не
  // игнорирует выбранную модель и резерв.
  const outcome = await runReviser(
    book,
    chapterNumber,
    contentBeforeRevision,
    summary,
    append,
    resolveCallRoute(resolveStageModelRoute(stage)),
    {
      // «Правок: 7 · применено 6 · не найдено 1» и диапазоны подсветки —
      // из того же поиска якорей, которым правится текст.
      onPatches: patches =>
        useRunStore
          .getState()
          .setLastPatches(buildRevisionDiff(chapterNumber, contentBeforeRevision, patches)),
      // Указание на прогон остаётся в силе и в ревизии: иначе «меньше описаний»
      // действовало бы только на первую правку текста.
      runDirective: useRunStore.getState().runDirective ?? undefined,
    }
  );

  // Прогон идёт без диалогов, поэтому «не применилось» и «сырой ответ» не
  // записываются в текст вообще: предупреждение в журнале — единственный след,
  // который увидит автор.
  const verdict = acceptRevision({
    original: contentBeforeRevision,
    revised: outcome.text,
    aborted: outcome.aborted,
    parsedAsPatches: !outcome.rawText,
    failed: outcome.failed,
  });
  if (verdict.decision !== 'apply') {
    // Вызов был, токены потрачены: шаг отмечается выполненным, иначе прогон
    // вечно предлагал бы повторить этап. Текст при этом не меняется.
    recordAgentRun(chapter.id, 'reviser', 'revision');
    markStageCompleted(chapter.id, 'revision', stage.agentId);
    useRunStore.getState().setLastPatches(null);
    pushRunEvent({
      kind: 'warning',
      text: `${verdict.message} · глава ${chapterNumber}`,
      chapterNumber,
    });
    return { stopped: false };
  }

  if (outcome.truncated) {
    pushRunEvent({
      kind: 'stage',
      level: 'info',
      text: `Правок больше ${MAX_PATCHES}: применены первые ${MAX_PATCHES} · глава ${chapterNumber}`,
      chapterNumber,
    });
  }

  const revised = outcome.text;

  // Гейт качества: «до/после» — два вызова Критика, поэтому без согласия автора
  // они не делаются. `never` в памяти сессии означает «не оценивать», `always`
  // снимает вопрос; паузу задаёт вызывающий прогон через `requestQualityGate`.
  let improved = true;
  let afterCritique: CritiqueResult | null = null;
  if (
    useSettingsStore.getState().qualityGate &&
    beforeCritique &&
    gateConsentAllowsAssessment() &&
    (await requestQualityGate(1))
  ) {
    try {
      const after = await runCritic(book, revised, chapterNumber);
      afterCritique = after;
      improved = qualityDelta(beforeCritique, after).verdict !== 'worse';
    } catch {
      improved = true;
    }
  }
  if (improved) {
    // Версия, к которой относится ревизия, могла устареть за время вызова:
    // запись поверх правки автора — тихая потеря, поэтому сверяем текст ещё раз.
    const freshBeforeWrite =
      readBook()?.chapters.find(item => item.id === chapter.id)?.content ?? '';
    if (freshBeforeWrite !== contentBeforeRevision) {
      useRunStore.getState().setLastPatches(null);
      pushRunEvent({
        kind: 'warning',
        text: `Текст главы изменился во время ревизии — правка не применена · глава ${chapterNumber}`,
        chapterNumber,
      });
      return { stopped: false };
    }
    // Маркеры иллюстраций/сносок проверяются до записи: ответ, потерявший их,
    // не должен заменить текст даже на мгновение.
    if (guardChapterMarkupBeforeWrite(contentBeforeRevision, revised, 'Мастер ревизии')) {
      useRunStore.getState().setLastPatches(null);
      pushRunEvent({
        kind: 'warning',
        text: `Ревизия потеряла маркеры главы — правка не применена · глава ${chapterNumber}`,
        chapterNumber,
      });
      return { stopped: false };
    }
    // Провенанс — до записи текста: промоушен `pendingRun` сверяет версии текста.
    recordAgentRun(chapter.id, 'reviser', 'revision');
    // Встроенный ревизор вызывается напрямую, без `StageRunResult`, поэтому
    // отметка шага ставится здесь тем же швом телеметрии: `agentId` этапа — тот,
    // что увидит `isStageDone`, а не жёсткое «reviser».
    markStageCompleted(chapter.id, 'revision', stage.agentId);
    const store = useBookStore.getState();
    store.updateChapterContent(
      chapter.id,
      revised,
      true,
      `Ревизия (непрерывная генерация): глава ${chapterNumber}`
    );
    // «До/после» и вердикт гейта — в провенанс прогона, не в отдельный ключ.
    if (afterCritique && beforeCritique) {
      const delta = qualityDelta(beforeCritique, afterCritique);
      store.setChapterAnalysis(chapter.id, chapterAnalysisFromCritique(afterCritique));
      store.setRevisionOutcome(chapter.id, {
        before: delta.before,
        after: delta.after,
        verdict: delta.verdict,
        at: Date.now(),
      });
    }
    await rerunWorldIfApplied();
  } else {
    /**
     * Ревизия **выполнялась**, но её результат отклонён: вызов был, токены
     * потрачены, оценка «после» получена. Поэтому шаг отмечается выполненным тем
     * же швом, что и успех, — неотмеченный шаг значил бы «этап не прошёл» и
     * приглашал бы повторить расход.
     *
     * «До/после» в провенанс главы (setRevisionOutcome/setChapterAnalysis) не
     * пишем: `CriticResultDialog` подписывает эту запись «Оценка по итоговому
     * тексту», а итоговый текст — прежний. Подпись стала бы ложью.
     */
    recordAgentRun(chapter.id, 'reviser', 'revision');
    markStageCompleted(chapter.id, 'revision', stage.agentId);
    // Дифф не применялся — подсветка «правок» на прежнем тексте не нужна.
    useRunStore.getState().setLastPatches(null);
    pushRunEvent({
      kind: 'warning',
      text: `Ревизия отклонена: оценка «после» ниже — текст главы ${chapterNumber} не изменён`,
      chapterNumber,
    });
  }
  return { stopped: false };
}
