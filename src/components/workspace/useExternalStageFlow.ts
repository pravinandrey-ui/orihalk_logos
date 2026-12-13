import { useRef, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { useRunStore } from '../../stores/useRunStore';
import { Book, Chapter } from '../../types/book';
import { PipelineStage } from '../../types/pipeline';
import { resolveRunStages, stageExternalChatId } from '../../utils/pipelineResolve';
import { getString } from '../../utils/localStore';
import { STORAGE_KEYS } from '../../utils/storageKeys';
import { estimateTokens } from '../../utils/llmClient';
import { getErrorMessage } from '../../utils/errors';
import { showActionToast, showError, showInfo, showSuccess } from '../../utils/toast';
import { countLabel } from '../../utils/pluralize';
import { runStructuralContinuity, mergeContinuity } from '../../utils/structuralContinuity';
import { buildRevisionSummary, countDiffItems } from '../../types/revision';
import {
  briefItemCount,
  briefSources,
  buildRevisionBriefFromState,
} from '../../utils/revisionBrief';
import { useContinuousGeneration } from '../../hooks/useContinuousGeneration';
import { DEFAULT_EXTERNAL_CHAT_ID } from '../../data/externalChats';
import { ParsedExternalResponse } from '../../utils/externalPrompt';
import { MAX_PATCHES, applyRevisionPatches, parseRevisionPatches } from '../../utils/patchApplier';
import { guardChapterMarkupBeforeWrite } from '../../utils/imageMarkerGuard';
import {
  ExtractedEntityDiffSchema,
  ContinuityCheckResultSchema,
  CritiqueResultSchema,
} from '../../agents/schemas';
import {
  buildExternalStagePrompt,
  enforceSourceQuotes,
  readWorldPassport,
  splitPlanTitle,
} from '../../agents/runner';
import { applyOrQueueChapterMeta } from './chapterMetaRun';
import { isAdHocStage } from '../../utils/adHocStage';
import { buildStageRunMeta } from '../../utils/analyticsProvenance';
import { recordStageCompletion } from '../../utils/runTelemetry';
import { resolveApplyChapter, resolveStageChapter } from '../../utils/applyTarget';
import { targetChapterMissingMessage } from '../../data/errorMessages';
import { AgentRunsApi } from './useAgentRuns';
import { ChannelPrompt, ExternalDialogState, isStageDone } from './workspaceTypes';

/**
 * Внешний контур рабочей зоны: открытие диалога этапа для ручного выполнения в
 * чате и применение разобранного ответа в книгу. Автопродолжение пайплайна и
 * API-диспетчеризация живут отдельно — `usePipelineRun`.
 */
export function useExternalStageFlow(args: {
  agents: AgentRunsApi;
  book: { currentBook: Book | null; activeChapter: Chapter | undefined };
  continuous: ReturnType<typeof useContinuousGeneration>;
  /** Текст главы изменился — предлагаем обновить Библию (как в API-пути). */
  onTextWritten?: () => void;
}) {
  const { agents, book, continuous, onTextWritten } = args;
  const { currentBook, activeChapter } = book;

  const updateChapterPlan = useBookStore(state => state.updateChapterPlan);
  const updateChapterTitle = useBookStore(state => state.updateChapterTitle);
  const updateChapterContent = useBookStore(state => state.updateChapterContent);
  const setChapterAnalysisPayload = useBookStore(state => state.setChapterAnalysisPayload);
  const applyEntityDiff = useBookStore(state => state.applyEntityDiff);
  const undoLastEntityApply = useBookStore(state => state.undoLastEntityApply);
  const continuityStructural = useSettingsStore(state => state.continuityStructural);

  // Ручной контур внешнего этапа: открытый диалог.
  const [externalDialog, setExternalDialog] = useState<ExternalDialogState | null>(null);
  /**
   * Черновик ответа, вставленного из чата. Живёт вне диалога, поэтому закрытие
   * (случайный клик, Escape) не стирает уже вставленный текст. Сбрасывается при
   * переходе к другому этапу и после успешного применения ответа.
   */
  const externalDraftRef = useRef('');
  const externalDraftStageRef = useRef<string | null>(null);
  // Главный CTA при этапе в режиме «Чат»: спрашиваем канал один раз (с памятью).
  const [channelPrompt, setChannelPrompt] = useState<ChannelPrompt | null>(null);

  const runStages = resolveRunStages(currentBook);

  const stageDone = (stage: (typeof runStages)[number]): boolean =>
    isStageDone(stage, currentBook, activeChapter);

  /**
   * Открывает диалог внешнего этапа: собирает промпт и запоминает контекст запуска.
   *
   * `chapterNumber` — глава прогона: пауза «внешний этап» помнит номер, а не id, и
   * автор мог переключить главу, пока прогон ждал. Без номера — активная глава
   * (ручной запуск этапа из строки действий).
   */
  const openExternalStage = (
    stage: PipelineStage,
    index: number,
    fromContinuous = false,
    notice?: string,
    chapterNumber?: number,
    /** Паспорт, уже собранный прогоном (выбор автора), важнее состояния сессии. */
    critiqueSummaryOverride?: string
  ) => {
    const activeBook = useBookStore.getState().currentBook;
    const activeId = useBookStore.getState().activeChapterId;
    const chapter = resolveStageChapter(activeBook, activeId, chapterNumber);
    if (!activeBook || !chapter) return;

    // «Паспорт правок» собирается из результатов **этой** главы. Раньше сюда
    // попадали замечания любого агента из сессии, и внешняя ревизия главы B
    // могла получить критику главы A.
    const brief = buildRevisionBriefFromState({
      critique: agents.critiqueChapterId === chapter.id ? agents.critiqueResult : null,
      beta: agents.betaChapterId === chapter.id ? agents.betaFeedback : null,
      continuity: agents.continuityChapterId === chapter.id ? agents.continuityResult : null,
    });
    // Метки автора к стилю в паспорт **не** кладём: они приезжают ревизору
    // блоком `[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]`, который сборщик этапа собирает
    // из главы. Паспорт остаётся про критика, бету и непрерывность.
    const critiqueSummary =
      critiqueSummaryOverride !== undefined
        ? critiqueSummaryOverride.trim()
        : buildRevisionSummary(brief);

    const stagePrompt = buildExternalStagePrompt(activeBook, stage, chapter.number, {
      critiqueSummary: critiqueSummary || undefined,
      // Указание на прогон едет и во внешний чат: пауза автопрогона и ручной
      // запуск обязаны собирать один и тот же промпт, иначе «меньше описаний»
      // действовало бы только на API-путь.
      runDirective: useRunStore.getState().runDirective ?? undefined,
    });
    const favorite = getString(STORAGE_KEYS.externalFavoriteChat);
    const chatId = favorite || stageExternalChatId(stage) || DEFAULT_EXTERNAL_CHAT_ID;

    // Другой этап **или другая глава** — другой ответ: черновик прошлого нельзя
    // тащить сюда, иначе ответ главы A применится к главе B.
    const draftKey = `${stage.id}:${chapter.id}`;
    if (externalDraftStageRef.current !== draftKey) {
      externalDraftStageRef.current = draftKey;
      externalDraftRef.current = '';
    }

    setExternalDialog({
      agentId: stagePrompt.agentId,
      agentName: stagePrompt.agentName,
      // Глава промпта — часть контракта диалога: ответ применится ровно к ней.
      chapterId: chapter.id,
      chapterNumber: chapter.number,
      textUpdatedAt: chapter.contentUpdatedAt ?? 0,
      // Обёртку собирает сам диалог под выбранный чат (per-chat → глобальный →
      // default) — тем же `buildExternalPrompt`, что и `runStage`.
      systemPrompt: stagePrompt.systemPrompt,
      userPrompt: stagePrompt.userPrompt,
      responseFormat: stagePrompt.responseFormat,
      kind: stage.kind,
      stageId: stage.id,
      stageIndex: index,
      stage,
      adHoc: isAdHocStage(stage),
      defaultChatId: chatId,
      openedAt: Date.now(),
      fromContinuous,
      notice,
      critiqueSummary: critiqueSummary || undefined,
      critiqueSources: briefSources(brief),
      critiqueCount: briefItemCount(brief),
    });
  };

  /**
   * Непрерывный прогон поставился на паузу до ручного выполнения этапа: сразу
   * открываем диалог внешнего чата (`fromContinuous`) — без тоста.
   *
   * Тост справа внизу мешал работать с текстом там, где диалог уже открылся сам.
   * Причина деградации (этап в режиме «API», но ключа нет) показывается
   * инлайн-баннером в шапке диалога (`notice`).
   */
  const externalStageNotice = (
    stageLabel: string,
    reason: string | undefined
  ): string | undefined => {
    if (reason === 'no-key') {
      return `Не задан API-ключ: этап «${stageLabel}» выполняется во внешнем чате. Промпт уже собран — скопируйте его в чат и верните ответ.`;
    }
    if (reason === 'model') {
      return `Модель этапа «${stageLabel}» недоступна: выполните его во внешнем чате. Промпт уже собран.`;
    }
    if (reason === 'quota') {
      return `У провайдера исчерпан лимит: этап «${stageLabel}» выполняется во внешнем чате. Промпт уже собран.`;
    }
    return undefined;
  };

  const handlePendingExternalStage = (stageId: string) => {
    const stages = resolveRunStages(useBookStore.getState().currentBook);
    const index = stages.findIndex(s => s.id === stageId);
    if (index < 0) return;
    const stage = stages[index];
    const reason = continuous.pendingExternalStage?.reason;
    openExternalStage(
      stage,
      index,
      true,
      externalStageNotice(stage.label, reason),
      // Глава прогона, а не открытая: пока этап ждал, автор мог переключиться.
      continuous.pendingExternalStage?.chapterNumber,
      continuous.pendingExternalStage?.critiqueSummary
    );
  };

  /**
   * Переоткрыть диалог этапа, которого ждёт прогон (кнопка «Открыть» в чипе
   * `ActionBar`): пользователь мог закрыть диалог, не применив ответ.
   */
  const handleReopenPendingExternalStage = () => {
    const pending = continuous.pendingExternalStage;
    if (!pending) return;
    const stages = resolveRunStages(useBookStore.getState().currentBook);
    const index = stages.findIndex(s => s.id === pending.stageId);
    if (index < 0) return;
    // Диалог собирается для главы прогона: автор мог переключить главу в дереве.
    openExternalStage(
      stages[index],
      index,
      true,
      externalStageNotice(stages[index].label, pending.reason),
      pending.chapterNumber,
      pending.critiqueSummary
    );
  };

  /**
   * Провенанс внешнего этапа: канал `external`, мета — тем же хелпером, что и в
   * API-пути. Вызывается **до** записи в книгу: `updateChapterContent`
   * промоутит `pendingRun` в `run` только если прогон стартовал из заменяемой
   * версии текста, поэтому порядок здесь смысловой, а не декоративный.
   *
   * Отметку шага ставит тот же шов (`recordStageCompletion`): этап выполнен
   * автором во внешнем чате — это тот же факт «этап отработал», и статус шага
   * после перезагрузки обязан быть «Готово», как и после прогона через API.
   */
  const markExternalRun = (activeBook: Book, chapterId: string, dialog: ExternalDialogState) => {
    // Синтетический этап (`adhoc:`) в пайплайне книги не живёт — берём его из
    // диалога, иначе провенанс терялся бы именно у агентов вне пайплайна.
    const stage =
      dialog.stage ?? resolveRunStages(activeBook).find(item => item.id === dialog.stageId);
    if (!stage) return;
    recordStageCompletion(
      chapterId,
      stage,
      buildStageRunMeta(activeBook, stage),
      'external',
      dialog.textUpdatedAt,
      {
        // Ревизия отметит шаг после записи текста (см. ветку 'revision').
        markStage: stage.kind !== 'revision',
      }
    );
  };

  /**
   * Прямое применение разобранного внешнего ответа в книгу. JSON валидируется
   * Zod-схемами агентов; при несовпадении бросаем — вызывающий код оставляет
   * диалог открытым и показывает тост с ошибкой.
   */
  const applyExternalResult = (s: ExternalDialogState, parsed: ParsedExternalResponse): boolean => {
    // Книга и глава читаются **в момент применения** и только по `chapterId`
    // диалога: за время работы в чате автор мог переключить главу (тогда ответ
    // уехал бы в чужой текст) или править текст (тогда патчи ревизии ищут якоря
    // в свежей версии, а не в снимке открытия диалога).
    const activeBook = useBookStore.getState().currentBook;
    const chapter = resolveApplyChapter(activeBook, s.chapterId);
    if (!activeBook || !chapter) {
      // Диалог остаётся открытым: скопированный ответ не теряется.
      showError(targetChapterMissingMessage(s.agentName));
      return false;
    }

    try {
      switch (s.kind) {
        case 'plan': {
          if (!parsed.text || !parsed.text.trim()) throw new Error('Ожидался текстовый план главы');
          const { title, plan } = splitPlanTitle(parsed.text);
          if (!plan.trim()) throw new Error('План пуст');
          markExternalRun(activeBook, chapter.id, s);
          updateChapterPlan(chapter.id, plan);
          if (title) updateChapterTitle(chapter.id, title, { source: 'ai' });
          showSuccess('План главы из внешнего чата применён');
          return true;
        }
        case 'prose': {
          if (!parsed.text || !parsed.text.trim()) throw new Error('Ожидался текст главы');
          // Маркеры — часть текста: ответ чата мог их не удержать. Проверяем
          // **до** записи, иначе автор на миг увидит текст без сносок/картинок.
          if (guardChapterMarkupBeforeWrite(chapter.content, parsed.text, s.agentName)) {
            throw new Error('В ответе потеряны маркеры главы — текст не применён.');
          }
          markExternalRun(activeBook, chapter.id, s);
          updateChapterContent(
            chapter.id,
            parsed.text,
            true,
            `Внешний чат: ${s.agentName}`,
            parsed.meta?.summary,
            parsed.meta?.ideas,
            parsed.meta?.title
          );
          showSuccess('Текст главы из внешнего чата применён');
          onTextWritten?.();
          return true;
        }
        case 'revision': {
          // Ревизор отвечает патчами `{ find, replace }` (см. `utils/patchApplier.ts`).
          // Внешний чат может вернуть и полный текст — тогда применяем его как раньше.
          const raw = parsed.text?.trim()
            ? parsed.text
            : parsed.json !== undefined
              ? JSON.stringify(parsed.json)
              : '';
          if (!raw) throw new Error('Ожидался текст главы или список правок');
          const parsedPatches = parseRevisionPatches(raw);
          if (!parsedPatches) {
            // Не контракт патчей: ответ не становится главой молча. Автор
            // видит предложение текста и решает сам — тот же диалог, что у прозы.
            agents.openTextProposal({
              agentName: s.agentName,
              proposedText: raw,
              chapterId: chapter.id,
              agentId: 'reviser',
              // Ответ относится к версии текста на входе; шаг закроется только
              // после принятия, как в ручном контуре.
              run: {
                agentId: 'reviser',
                kind: 'revision',
                // Версия, которую видел внешний чат: если текст изменился,
                // предложение не должно промоутиться как прогон по новому.
                textUpdatedAt: s.textUpdatedAt ?? chapter.contentUpdatedAt,
              },
              markStage: { kind: 'revision', agentId: s.agentId },
            });
            showInfo('Ответ не похож на патчи — показан как предложение текста');
            return true;
          }
          const patched = applyRevisionPatches(chapter.content || '', parsedPatches.patches);
          if (patched.aborted) {
            // Ничего не применяем: целостность текста важнее «частичной» правки.
            throw new Error(
              `Правка не применилась: ${patched.failed[0]?.reason ?? 'цитаты не найдены'}. Пришлите полный текст главы или повторите правку.`
            );
          }
          const nextText = patched.text;
          if (!nextText.trim()) throw new Error('Ожидался текст главы или список правок');
          if (parsedPatches.truncated) {
            showInfo(`Правок больше ${MAX_PATCHES}: применены первые ${MAX_PATCHES}`);
          }
          // Ревизия правит текст точечно, но патч может задеть строку маркера.
          // Проверка до записи: потерянный маркер не должен даже на мгновение
          // заменить главу.
          if (guardChapterMarkupBeforeWrite(chapter.content, nextText, s.agentName)) {
            throw new Error('В ревизии потеряны маркеры главы — правка не применена.');
          }
          markExternalRun(activeBook, chapter.id, s);
          updateChapterContent(
            chapter.id,
            nextText,
            true,
            `Ревизия из внешнего чата: ${s.agentName}`
          );
          agents.markRevisionDone(s.agentId, chapter.id);
          showSuccess('Ревизия из внешнего чата применена');
          onTextWritten?.();
          return true;
        }
        case 'world': {
          const diff = ExtractedEntityDiffSchema.parse(parsed.json);
          // Тот же конвейер проверки цитат, что и в API-пути: запись без
          // дословной цитаты в дифф не попадает. Внешний контур применяет дифф
          // без диалога, поэтому об отброшенных записях говорит тихий тост.
          const enforced = enforceSourceQuotes(diff, chapter.content || '');
          markExternalRun(activeBook, chapter.id, s);
          applyEntityDiff(chapter.id, enforced.diff, {
            actualize: countDiffItems(enforced.diff) > 0 || enforced.rejected.length === 0,
          });
          // Паспорт из того же ответа пишется тем же писателем, что и у API:
          // внешний «Мир» — такой же вход, просто ответ вставил автор.
          const meta = readWorldPassport(enforced.diff);
          if (meta) applyOrQueueChapterMeta(activeBook, chapter, meta, chapter.number);
          if (enforced.rejected.length > 0) {
            showInfo(
              `Мир: ${countLabel(enforced.rejected.length, [
                'запись не применена',
                'записи не применены',
                'записей не применены',
              ])} — нет цитаты в тексте главы`
            );
          }
          showActionToast(
            meta
              ? 'Изменения мира применены · паспорт главы обновлён'
              : 'Изменения мира применены',
            {
              actionLabel: 'Отменить',
              onAction: () => {
                if (undoLastEntityApply()) showSuccess('Изменения мира отменены');
              },
            }
          );
          return true;
        }
        case 'analysis': {
          const promptVersion = s.textUpdatedAt ?? chapter.contentUpdatedAt ?? 0;
          const currentVersion = chapter.contentUpdatedAt ?? 0;
          if (promptVersion !== currentVersion) {
            showInfo(
              'Текст главы изменился после сборки промпта — замечания помечены как устаревшие.'
            );
          }
          markExternalRun(activeBook, chapter.id, s);
          if (s.agentId === 'continuityChecker') {
            const llm = ContinuityCheckResultSchema.parse(parsed.json);
            // Локальная проверка считается здесь же: внешний чат не должен
            // «терять» структурные замечания, которые API-путь показывает всегда.
            const structural = continuityStructural
              ? runStructuralContinuity(activeBook, chapter.content || '', chapter.number)
              : null;
            agents.setContinuityResult(mergeContinuity(structural, llm));
            // Ревизия прогона читает analysisResults, а не состояние диалога:
            // без этой записи ручная проверка непрерывности в неё не доедет.
            useRunStore.getState().appendChapterInsight(chapter.number, {
              agentId: 'continuityChecker',
              text: JSON.stringify(llm),
              textUpdatedAt: promptVersion,
            });
            // И в главу: после перезагрузки сессии замечания останутся доступны
            // ревизии без нового оплаченного вызова.
            setChapterAnalysisPayload(chapter.id, {
              continuity: JSON.stringify(llm),
              textUpdatedAt: promptVersion,
            });
            agents.markAnalysisDone('continuityChecker', chapter.id);
            agents.setIsContinuityOpen(true);
            showSuccess('Проверка непрерывности из внешнего чата готова');
            return true;
          }
          if (s.agentId === 'critic') {
            const critique = CritiqueResultSchema.parse(parsed.json);
            agents.setCritiqueResult(critique);
            // Замечания принадлежат главе, по которой получены: ревизия «до/после»
            // не должна применить их к другой главе.
            agents.setCritiqueChapterId(chapter.id);
            agents.setCritiqueTextUpdatedAt(promptVersion);
            useRunStore.getState().appendChapterInsight(chapter.number, {
              agentId: 'critic',
              text: JSON.stringify(critique),
              textUpdatedAt: promptVersion,
            });
            // Тот же ответ — в постоянное поле главы (см. `analysisPayload`).
            setChapterAnalysisPayload(chapter.id, {
              critic: JSON.stringify(critique),
              textUpdatedAt: promptVersion,
            });
            agents.markAnalysisDone('critic', chapter.id);
            agents.setIsCriticOpen(true);
            showSuccess('Критика из внешнего чата готова');
            return true;
          }
          // Свой JSON-analysis-агент: схему Критика к нему не применяем —
          // показываем нейтральный результат в том же диалоге отзыва.
          const neutral =
            parsed.text?.trim() ||
            (parsed.json !== undefined ? JSON.stringify(parsed.json, null, 2) : '');
          if (!neutral.trim()) throw new Error('Ожидался текст отзыва');
          agents.setBetaFeedback(neutral);
          agents.setBetaChapterId(chapter.id);
          useRunStore.getState().appendChapterInsight(chapter.number, {
            agentId: s.agentId,
            text: neutral,
            textUpdatedAt: promptVersion,
          });
          // Свой analysis-агент показывается в диалоге беты, но в payload
          // получает собственное поле по `agentId`: иначе он затирал отзыв
          // штатного бета-читателя.
          setChapterAnalysisPayload(chapter.id, {
            custom: { [s.agentId]: neutral },
            textUpdatedAt: promptVersion,
          });
          agents.markAnalysisDone(s.agentId, chapter.id);
          agents.setIsCriticOpen(true);
          showSuccess('Результат агента из внешнего чата готов');
          return true;
        }
        default:
          return false;
      }
    } catch (e) {
      showError(getErrorMessage(e) || 'Ответ не соответствует ожидаемому формату');
      return false;
    }
  };

  /**
   * Журналируем внешний вызов: «сэкономленные» токены/деньги считаем по активному
   * провайдеру и модели на момент применения (тем же `estimateTokens`, что и API).
   */
  const recordExternalDialogCall = (
    dialog: ExternalDialogState,
    parsed: ParsedExternalResponse,
    prompt: string
  ) => {
    const responseText =
      parsed.text ?? (parsed.json !== undefined ? JSON.stringify(parsed.json) : '');
    const promptTokens = estimateTokens(prompt);
    const completionTokens = estimateTokens(responseText);
    const { provider, config } = useSettingsStore.getState().getActiveConfig();
    const activeBook = useBookStore.getState().currentBook;

    useApiStatsStore.getState().recordExternalCall({
      agentName: dialog.agentName,
      agentId: dialog.agentId,
      provider,
      model: config.model,
      promptTokens,
      completionTokens,
      durationMs: Math.max(1, Date.now() - dialog.openedAt),
      // Номер главы прогона: статистика не должна переезжать на главу, которую
      // автор открыл уже после запуска этапа.
      chapterNumber: dialog.chapterNumber,
      // Внешний этап тоже расход книги: экономия должна расти у открытой книги,
      // а не только в общем итоге приложения.
      bookId: activeBook?.id,
    });
  };

  /** Применённый ответ больше не нужен: следующий вход в чат начнётся с пустого поля. */
  const resetExternalDraft = () => {
    externalDraftRef.current = '';
  };

  return {
    externalDialog,
    setExternalDialog,
    externalDraftRef,
    resetExternalDraft,
    channelPrompt,
    setChannelPrompt,
    runStages,
    stageDone,
    openExternalStage,
    handlePendingExternalStage,
    handleReopenPendingExternalStage,
    applyExternalResult,
    recordExternalDialogCall,
  };
}

export type ExternalStageApi = ReturnType<typeof useExternalStageFlow>;
