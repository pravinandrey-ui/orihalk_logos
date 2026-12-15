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
import { runCritic, runReviser, StageOutput, StageRunOptions } from '../agents/runner';
import { chapterAnalysisFromCritique, qualityDelta } from '../utils/quality';
import { markStageCompleted, recordAgentRun } from '../utils/runTelemetry';
import { resolveCallRoute, resolveStageModelRoute } from '../utils/stageModelRouting';
import { gateConsentAllowsAssessment } from '../utils/gateConsent';
import {
  AnalysisResult,
  buildRevisionBriefFromAnalyses,
  tryParseCritique,
} from '../utils/revisionBrief';
import { analysisResultsFromPayload } from '../utils/chapterAnalysisPayload';
import { buildRevisionSummary, RevisionBrief } from '../types/revision';
import { hasStyleFeedback } from '../utils/styleFeedback';
import { describeRevisionSkip, shouldSkipRevision } from './continuousRevisionSkip';
import { useRunStore, pushRunEvent } from '../stores/useRunStore';
import { buildRevisionDiff } from '../utils/revisionDiff';
import { guardChapterMarkupBeforeWrite } from '../utils/imageMarkerGuard';
import { MAX_PATCHES } from '../utils/patchApplier';
import { acceptRevision } from '../utils/revisionAccept';
import { checkRevisionIntegrity } from '../utils/revisionIntegrity';
import { checkRevisionBudget } from '../utils/revisionBudget';
import { compareProseQuality } from '../utils/proseQuality';
import { resolveQualityProfile, toProseQualityOptions } from '../utils/qualityProfile';
import { resolveBookPipeline } from '../utils/pipelineResolve';
import { LEAN_PIPELINE_ID } from '../data/pipelines';
import { filterBriefToDefaultTriage } from '../utils/revisionTriage';
import { isMarkupOnlyChange } from '../utils/textVersion';
import type { TextProposalState } from '../components/workspace/workspaceTypes';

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
  waitForManualStage: (
    stage: PipelineStage,
    reason?: 'manual' | 'no-key' | 'model' | 'quota',
    critiqueSummary?: string
  ) => Promise<boolean>;
  runStageHere: (
    stage: PipelineStage,
    withTokens?: boolean,
    opts?: StageRunOptions
  ) => Promise<StageOutput | null>;
  /** Текст изменился — повторить «Мир», если он в этой главе уже выполнялся. */
  rerunWorldIfApplied: () => Promise<void>;
  /**
   * Показать ответ ревизии, который нельзя применять молча (полный текст или
   * слишком сильное ужатие). Прогон идёт без диалогов, поэтому без этого шва
   * оплаченный ответ терялся бы в предупреждении журнала.
   */
  openTextProposal?: (proposal: TextProposalState) => void;
  /**
   * Выбранный автором «паспорт правок» (пауза «замечания → ревизия`). Не задан —
   * в ревизию идут все замечания analysis-этапов, как раньше.
   */
  brief?: RevisionBrief;
  /** Автор нажал «Пропустить без ревизии» — этап не выполняется вообще. */
  skipRevision?: boolean;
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
): Promise<{ stopped: boolean; skipped?: boolean; rejected?: boolean }> {
  const {
    readBook,
    chapter,
    chapterNumber,
    analysisResults,
    append,
    setStep,
    stopRef,
    isExternalForRun,
    waitForManualStage,
    runStageHere,
    rerunWorldIfApplied,
    openTextProposal,
    brief,
    skipRevision,
    skipRevisionWhenClean,
    setStatus,
    requestQualityGate,
  } = deps;

  if (!chapter.content?.trim()) return { stopped: false };
  // Ревизия не пропускается только потому, что текст уже был до этой попытки:
  // после остановки на середине главы (проза записана, ревизия ещё нет) это
  // теряло незавершённый обязательный этап. Вызывающий прогон сам пропускает
  // ревизию, если она уже закрыта по `isStageDone`.
  // «Пропустить без ревизии» — это решение автора, а не пустой паспорт:
  // последний всё равно запускает ревизора с нейтральной инструкцией.
  if (skipRevision) return { stopped: false, skipped: true };

  // «Паспорт правок» нужен и своему агенту, и внешнему чату, поэтому собираем
  // его до развилки по исполнителю: иначе во внешний промпт уехал бы случайный
  // бриф из состояния ручных запусков. Внешние analysis-этапы живут в
  // `chapterInsights`; без слияния их оплаченный результат пропадал бы.
  const storedInsights = useRunStore.getState().chapterInsights;
  const insightResults =
    storedInsights?.chapterNumber === chapterNumber ? storedInsights.results : [];
  const allResults = [...analysisResults];
  for (const item of insightResults) {
    if (!allResults.some(existing => existing.agentId === item.agentId && existing.text === item.text)) {
      allResults.push(item);
    }
  }
  if (allResults.length === 0) {
    // Сессия пуста (например, после перезагрузки): замечания уже лежат в главе.
    // Это фолбэк, а не второй источник правды — свежие результаты выше важнее.
    const savedPayload =
      readBook()?.chapters.find(item => item.id === chapter.id)?.analysisPayload ??
      chapter.analysisPayload;
    allResults.push(...analysisResultsFromPayload(savedPayload));
  }
  const currentVersion = readBook()?.chapters.find(item => item.id === chapter.id)?.contentUpdatedAt;
  const hasStaleAnalysis =
    currentVersion !== undefined &&
    allResults.some(
      result => result.textUpdatedAt !== undefined && result.textUpdatedAt !== currentVersion
    );
  if (hasStaleAnalysis) {
    pushRunEvent({
      kind: 'warning',
      text: `Текст главы ${chapterNumber} изменился после анализа — замечания относятся к прежней версии, проверьте правку`,
      chapterNumber,
    });
  }
  // «Лёгкий 20/80» фильтрует только автоматический бриф: если автор сам
  // отметил пункты в паузе, его выбор сильнее пресета.
  const autoBrief = buildRevisionBriefFromAnalyses(allResults);
  const leanPreset = resolveBookPipeline(readBook()).id === LEAN_PIPELINE_ID;
  const effectiveBrief =
    brief ?? (leanPreset ? filterBriefToDefaultTriage(autoBrief) : autoBrief);
  const summary = buildRevisionSummary(effectiveBrief);

  // Своего агента на этапе ревизии запускаем как есть.
  if (stage.agentId !== 'reviser') {
    if (isExternalForRun(stage)) {
      const before = readBook()?.chapters.find(item => item.id === chapter.id)?.contentUpdatedAt ?? 0;
      if (await waitForManualStage(stage, undefined, summary)) return { stopped: true };
      const after = readBook()?.chapters.find(item => item.id === chapter.id)?.contentUpdatedAt ?? 0;
      if (after !== before) await rerunWorldIfApplied();
      return { stopped: false };
    }
    setStep(stage);
    const result = await runStageHere(stage, true, { critiqueSummary: summary });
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
        // Свой агент вернул полный текст, а не патчи: проверяем только
        // противоречия внутри результата, зависимости патчей здесь не при чём.
        integrity: checkRevisionIntegrity({ original: before, revised: result.prose, patches: [] }),
        budget: checkRevisionBudget(before, result.prose),
      });
      if (verdict.decision !== 'apply') {
        if (verdict.decision === 'propose' && openTextProposal) {
          // Полный текст/сильное ужатие — не мусор: показываем предложением,
          // как в ручном контуре, и закрываем шаг только после принятия.
          openTextProposal({
            agentName: 'Мастер ревизии',
            proposedText: result.prose,
            chapterId: chapter.id,
            agentId: stage.agentId,
            run: {
              agentId: stage.agentId,
              kind: 'revision',
              textUpdatedAt: chapter.contentUpdatedAt,
            },
            markStage: { kind: 'revision', agentId: stage.agentId },
          });
          pushRunEvent({
            kind: 'warning',
            text: `Ответ ревизии главы ${chapterNumber} ждёт решения в диалоге предложения`,
            chapterNumber,
          });
          return { stopped: false };
        }
        pushRunEvent({
          kind: 'warning',
          text: `${verdict.message} · глава ${chapterNumber}`,
          chapterNumber,
        });
        return { stopped: false, rejected: true };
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
      // Отметка — после записи: её timestamp должен быть не старше новой версии
      // текста, иначе `isStageDone` сразу покажет этап невыполненным.
      markStageCompleted(chapter.id, 'revision', stage.agentId);
      await rerunWorldIfApplied();
    }
    return { stopped: false };
  }

  // Мастер ревизии вызывается напрямую (ревизия + критик), поэтому канал
  // проверяем здесь: под «Внешним чатом» API не трогаем вообще.
  if (isExternalForRun(stage)) {
    const before = readBook()?.chapters.find(item => item.id === chapter.id)?.contentUpdatedAt ?? 0;
    if (await waitForManualStage(stage, undefined, summary)) return { stopped: true };
    const after = readBook()?.chapters.find(item => item.id === chapter.id)?.contentUpdatedAt ?? 0;
    // Внешняя ревизия тоже меняет текст: канон не должен остаться от версии до
    // неё. API-ветка делает этот повтор; раньше чат-ветка молча пропускала.
    if (after !== before) await rerunWorldIfApplied();
    return { stopped: false };
  }

  // Оценка «до» — только из уже отработавшего этапа «Критика». Скрытого вызова
  // Критика здесь больше нет: при внешнем канале это был расход ключа за спиной
  // автора. Нет оценки — `null`, и ревизия выполняется как обычно.
  const critiqueText =
    [...allResults].reverse().find(result => result.agentId === 'critic')?.text ?? '';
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
    malformed: outcome.malformed,
    truncatedResponse: outcome.truncatedResponse,
    // Патч, меняющий факт и не обновляющий зависимые абзацы, — тот самый
    // дефект главы 1 «Повтора». Такой ответ не пишем: пусть автор увидит
    // причину и решит, нужна ли полная переработка.
    integrity: checkRevisionIntegrity({
      original: contentBeforeRevision,
      revised: outcome.text,
      patches: outcome.applied,
    }),
    budget: checkRevisionBudget(contentBeforeRevision, outcome.text, outcome.applied),
  });
  if (verdict.decision !== 'apply') {
    useRunStore.getState().setLastPatches(null);
    if (verdict.decision === 'propose' && openTextProposal) {
      // Полный текст/сильное ужатие не теряем: предложение можно принять и
      // только тогда шаг закроется. Молчаливое «Готово» при старом тексте —
      // ложь, которую автор видел после перезагрузки.
      openTextProposal({
        agentName: 'Мастер ревизии',
        proposedText: outcome.text,
        chapterId: chapter.id,
        agentId: 'reviser',
        run: {
          agentId: 'reviser',
          kind: 'revision',
          textUpdatedAt: chapter.contentUpdatedAt,
        },
        markStage: { kind: 'revision', agentId: stage.agentId },
      });
      pushRunEvent({
        kind: 'warning',
        text: `Ответ ревизии главы ${chapterNumber} ждёт решения в диалоге предложения`,
        chapterNumber,
      });
      return { stopped: false };
    }
    pushRunEvent({
      kind: 'warning',
      text: `${verdict.message} · глава ${chapterNumber}`,
      chapterNumber,
    });
    return { stopped: false, rejected: true };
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
  // Детерминированный стоп-сигнал: даже если критик не вызван, автор видит в
  // журнале, что ревизия добавила сравнений/клише. Это предупреждение, а не
  // запрет: решение всё равно за автором.
  const proseDelta = compareProseQuality(
    contentBeforeRevision,
    revised,
    toProseQualityOptions(resolveQualityProfile(book))
  );
  if (proseDelta.worse) {
    pushRunEvent({
      kind: 'warning',
      text: `Ревизия добавила симптомов прозы: замечаний ${proseDelta.beforeIssues} → ${proseDelta.afterIssues}, сравнений ${proseDelta.beforeSimilesPer1000Words} → ${proseDelta.afterSimilesPer1000Words} на 1 000 слов · глава ${chapterNumber}`,
      chapterNumber,
    });
  }

  // Гейт качества: «до/после» — два вызова Критика, поэтому без согласия автора
  // они не делаются. `never` в памяти сессии означает «не оценивать», `always`
  // снимает вопрос; паузу задаёт вызывающий прогон через `requestQualityGate`.
  let improved = true;
  let rejectionReason = 'оценка «после» ниже';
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
      const qualityVerdict = qualityDelta(beforeCritique, after).verdict;
      // Симптомы прозы — второй судья: если сравнений/клише стало больше,
      // ревизия не перезаписывает текст, даже когда критик поставил выше.
      // Автор в ручном диалоге видит причину и может принять вручную.
      improved = qualityVerdict !== 'worse' && !proseDelta.worse;
      if (!improved) {
        rejectionReason = proseDelta.worse ? 'симптомы прозы ухудшились' : 'оценка «после» ниже';
      }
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
    const store = useBookStore.getState();
    const textChanged = revised !== contentBeforeRevision;
    // Провенанс — только на реальную правку прозы: идентичный текст и правка
    // только разметки не промоутят `pendingRun`, и он остался бы висеть.
    if (textChanged && !isMarkupOnlyChange(contentBeforeRevision, revised)) {
      recordAgentRun(chapter.id, 'reviser', 'revision');
    }
    if (textChanged) {
      store.updateChapterContent(
        chapter.id,
        revised,
        true,
        `Ревизия (непрерывная генерация): глава ${chapterNumber}`
      );
    }
    // Встроенный ревизор вызывается напрямую, без `StageRunResult`, поэтому
    // отметка шага ставится здесь тем же швом телеметрии: `agentId` этапа — тот,
    // что увидит `isStageDone`, а не жёсткое «reviser». Только после записи:
    // отметка должна быть не старше `contentUpdatedAt`.
    markStageCompleted(chapter.id, 'revision', stage.agentId);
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
    if (textChanged) await rerunWorldIfApplied();
  } else {
    /**
     * Ревизия выполнялась, но результат отклонён: текст не изменён. Шаг **не**
     * отмечаем выполненным: после перезагрузки автор иначе видел бы «Ревизия
     * выполнена» при прежнем тексте и не знал бы, что правка не применилась.
     * Токены уже потрачены — это видно в журнале вызовов; честный статус важнее
     * попытки спрятать повтор.
     *
     * «До/после» в провенанс главы не пишем: `CriticResultDialog` подписывает
     * эту запись «Оценка по итоговому тексту», а итоговый текст — прежний.
     */
    useRunStore.getState().setLastPatches(null);
    pushRunEvent({
      kind: 'warning',
      text: `Ревизия отклонена: ${rejectionReason} — текст главы ${chapterNumber} не изменён, этап оставлен открытым`,
      chapterNumber,
    });
  }
  return { stopped: false, ...(improved ? {} : { rejected: true }) };
}
