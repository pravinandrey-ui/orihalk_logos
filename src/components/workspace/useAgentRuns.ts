import { type MutableRefObject, useRef } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useAgentStore } from '../../stores/useAgentStore';
import { resolvePromptSetId } from '../../data/workTypes';
import { Book, Chapter } from '../../types/book';
import {
  RevisionBrief,
  RevisionRemarkBreakdown,
  buildRevisionSummary,
  isRevisionBriefEmpty,
} from '../../types/revision';
import { buildPaletteRevisionBrief } from '../../utils/chapterAnalysisPayload';
import { buildStyleFeedbackSummary } from '../../utils/styleFeedback';
import {
  customAgentInputs,
  runBetaReader,
  runChapterPlanner,
  runContinuityChecker,
  runCritic,
  runCustomAgent,
  runEditor,
  runEntityExtractorDetailed,
  runProofreader,
  splitPlanTitle,
} from '../../agents/runner';
import { showError, showInfo, showSuccess } from '../../utils/toast';
import { recordAgentRun } from '../../utils/runTelemetry';
import { reportError } from '../../utils/errorReporter';
import { resolveApplyChapter } from '../../utils/applyTarget';
import { targetChapterMissingMessage } from '../../data/errorMessages';
import { chapterAnalysisFromCritique } from '../../utils/quality';
import { ProposalsApi } from './useProposals';
import { RunContext } from './useRunContext';
import { WriterRunApi } from './useWriterRun';
import { useRevisionRun } from './useRevisionRun';
import { WriterChannelBridge } from './workspaceTypes';
import { resolveRunStages } from '../../utils/pipelineResolve';
import { launchMetaChannel } from '../../utils/launchChannel';
import { proposalForAgentRun } from './agentProposal';
import { useStageChannel } from './useStageChannel';
import { useAgentRunState } from './agentRunState';
import { applyWorldPassport } from './chapterMetaRun';

/**
 * Одиночные агенты рабочей зоны: восемь встроенных обработчиков, свои агенты,
 * палитра команд и ревизия «до/после». Результаты живут в `useAgentRunState`.
 */
export function useAgentRuns(args: {
  ctx: RunContext;
  proposals: ProposalsApi;
  writer: WriterRunApi;
  book: { currentBook: Book | null; activeChapter: Chapter | undefined };
  /** Мост во внешний контур: открыть этап в чате (создаётся позже). */
  bridge: MutableRefObject<WriterChannelBridge | null>;
}) {
  const { ctx, proposals, writer, book, bridge } = args;
  const { currentBook, activeChapter } = book;

  const updateChapterPlan = useBookStore(state => state.updateChapterPlan);
  const updateChapterTitle = useBookStore(state => state.updateChapterTitle);
  const markStageDone = useBookStore(state => state.markStageDone);
  const setChapterAnalysisPayload = useBookStore(state => state.setChapterAnalysisPayload);
  const continuityLlm = useSettingsStore(state => state.continuityLlm);

  // Результаты агентов и открытые по ним диалоги — состояние сессии, вынесенное
  // в свой хук (бюджет файла); правила записи книги остались здесь.
  const results = useAgentRunState();
  // Значения читает UI (они уходят наружу спредом), обработчикам нужны сеттеры.
  const {
    setEntityDiff,
    setEntityDiffChapterId,
    setEntityRejected,
    setIsDiffOpen,
    continuityResult,
    setContinuityResult,
    continuityChapterId,
    setContinuityChapterId,
    setIsContinuityOpen,
    critiqueResult,
    setCritiqueResult,
    critiqueTextUpdatedAt,
    setCritiqueTextUpdatedAt,
    betaFeedback,
    setBetaFeedback,
    betaChapterId,
    setBetaChapterId,
    setIsCriticOpen,
    critiqueChapterId,
    setCritiqueChapterId,
  } = results;

  /** Этап книги для проверки маршрута: у него может быть своя модель с ключом. */
  const stageFor = (agentId: string) =>
    resolveRunStages(currentBook).find(stage => stage.agentId === agentId);

  // Пайплайн: отметки «агент отработал по главе» пишутся в книгу (`stageMarks`),
  // поэтому статус шага переживает перезагрузку. Ключ — agentId, а не kind.
  const markAnalysisDone = (agentId: string, chapterId: string) =>
    markStageDone(chapterId, 'analysis', agentId);
  const markRevisionDone = (agentId: string, chapterId: string) =>
    markStageDone(chapterId, 'revision', agentId);

  // Канал ручного запуска (диалог этапа или вызов раннера) — свой хук: он не
  // держит ни одного обработчика, а файл уже был за порогом размера.
  const { openStageInChat, runsInChat } = useStageChannel({ currentBook, bridge });

  /**
   * Единый вход в диалог внешнего чата для ручных запусков.
   *
   * Мост может быть ещё не готов (первый рендер, перезагрузка страницы), и
   * `openStageInChat` тогда возвращает `false`. Молчаливое «ничего не произошло»
   * выглядит как сломанная кнопка, поэтому причина называется вслух.
   */
  const openChatStage = (
    agentId: string,
    notice?: string,
    options?: { chapterNumber?: number; critiqueSummary?: string }
  ): boolean => {
    const opened = openStageInChat(agentId, notice, options);
    if (!opened) {
      showInfo('Диалог внешнего чата ещё не готов — откройте его и повторите.');
    }
    return opened;
  };

  /**
   * Обвязка ручного запуска: занятость → вызов → сброс. Была продублирована в
   * каждом обработчике; ошибку показывает `reportAgentError` (слой выбирает он).
   *
   * Замок держится в `ref`, а не только в состоянии: быстрый повторный клик или
   * два входа (меню и горячая клавиша) успевают проскочить до перерисовки, и
   * тогда один агент запускался бы дважды за один расход токенов.
   */
  const manualRunLock = useRef(false);
  const guarded = async (busyName: string, errorLabel: string, run: () => Promise<void>) => {
    if (manualRunLock.current) {
      showInfo('Запуск уже идёт — дождитесь ответа.');
      return;
    }
    manualRunLock.current = true;
    ctx.setIsBusy(true);
    ctx.setBusyAgentName(busyName);
    try {
      await run();
    } catch (e) {
      ctx.reportAgentError(e, errorLabel);
    } finally {
      manualRunLock.current = false;
      ctx.setIsBusy(false);
      ctx.setBusyAgentName(null);
    }
  };

  // Ревизия «до/после» вынесена в отдельный хук: файл не растёт.
  const revision = useRevisionRun({
    ctx,
    book,
    critiqueResult,
    critiqueChapterId,
    critiqueTextUpdatedAt,
    // Внешний канал ревизии: диалог чата несёт паспорт правок и заметки стиля,
    // поэтому «Переписать по замечаниям» больше не уходит в API молча.
    openRevisionInChat: (summary, targetChapterId) => {
      const chapter = targetChapterId
        ? currentBook?.chapters.find(item => item.id === targetChapterId)
        : activeChapter;
      return openStageInChat(
        'reviser',
        'Ревизия выполняется бесплатно во внешнем чате — ответ вставите обратно.',
        { chapterNumber: chapter?.number, critiqueSummary: summary }
      );
    },
    // Оценка «до/после» при внешнем Критике: API не вызывается, открываем чат.
    openCriticInChat: () => {
      openChatStage('critic');
    },
    onCloseCritic: () => setIsCriticOpen(false),
    onCloseContinuity: () => setIsContinuityOpen(false),
    onRevisionApplied: chapterId => markRevisionDone('reviser', chapterId),
    // Сырой ответ ревизии и «ужатая» правка идут предложением, а не в главу.
    openTextProposal: proposals.openTextProposal,
  });
  const { handleRunReviser, revisionReview, setRevisionReview } = revision;

  // 1. Outliner (Архитектор сюжета)
  const handleRunOutliner = async () => {
    if (!currentBook || !activeChapter) {
      showError('Выберите главу для запуска архитектора.');
      return;
    }
    // Канал этапа важнее привычки: архитектор в чате открывает диалог этапа.
    if (runsInChat('outliner')) {
      openChatStage('outliner');
      return;
    }
    if (!ctx.checkKeyBeforeRun(stageFor('outliner'))) return;
    await guarded('Архитектор сюжета…', 'Ошибка генерации плана', async () => {
      // План строится из саммари предыдущей главы: иначе архитектор «забывает»
      // только что написанное и переоткрывает закрытые линии.
      const prior = currentBook.chapters.find(ch => ch.number === activeChapter.number - 1);
      // Одна реализация планировщика: `runChapterPlanner` (как в прогоне).
      const { title, plan } = await runChapterPlanner(
        currentBook,
        activeChapter.number,
        ctx.streamHandler,
        prior?.summary?.trim() || undefined
      );
      if (plan && plan.trim()) {
        recordAgentRun(activeChapter.id, 'outliner', 'plan');
        updateChapterPlan(activeChapter.id, plan);
        if (title) updateChapterTitle(activeChapter.id, title, { source: 'ai' });
        showSuccess('План главы готов');
      } else {
        showError(ctx.emptyOutputMessage('Архитектор сюжета'));
      }
    });
  };

  // 3. Editor (Стилистический редактор)
  const handleRunEditor = async () => {
    if (!currentBook || !activeChapter || !activeChapter.content) {
      showError('В выбранной главе нет текста — агенту нечего читать.');
      return;
    }
    // Канал этапа важнее привычки: редактор в чате открывает диалог, а не API.
    if (runsInChat('editor')) {
      openChatStage('editor');
      return;
    }
    if (!ctx.checkKeyBeforeRun(stageFor('editor'))) return;
    await guarded(
      'Стилистический редактор…',
      'Ошибка редактирования текста',
      async () => {
        // Номер главы: редактор видит метки автора, фокал и ветку этой главы —
        // тот же промпт, что уходит во внешний чат.
        const polished = await runEditor(
          currentBook,
          activeChapter.content,
          activeChapter.number,
          ctx.streamHandler
        );
        if (polished && polished.trim()) {
          // Провенанс и отметка шага едут в предложение: редактура случилась при
          // «Принять / Заменить / Дописать», а не в момент ответа модели. Иначе
          // «Отклонить» закрывало бы шаг, и прогон считал бы редактуру сделанной.
          proposals.openTextProposal(
            proposalForAgentRun({
              agentId: 'editor',
              agentName: 'Стилистический редактор',
              text: polished,
              chapter: activeChapter,
              kind: 'revision',
              markStage: { kind: 'revision', agentId: 'editor' },
            })
          );
          showSuccess('Отредактированный текст готов — проверьте предложение');
        } else {
          showError(ctx.emptyOutputMessage('Стилистический редактор'));
        }
      }
    );
  };

  /**
   * Корректор: последний проход по готовому тексту. Канал — тот же, что у книги:
   * выбран чат — открываем чат, выбран API — идём в API, без тихой подмены.
   */
  const handleRunProofreader = async () => {
    if (!currentBook || !activeChapter || !activeChapter.content) {
      showError('В выбранной главе нет текста — корректору нечего вычитывать.');
      return;
    }
    // Канал книги: у корректора нет этапа в пайплайне, поэтому спрашиваем
    // канал служебного агента (сессия → канал прогона → настройка).
    if (launchMetaChannel(currentBook, 'proofreader') === 'external') {
      // Мост чата может быть ещё не готов (первый рендер). Молча вернуться —
      // значит «кнопка не работает»: говорим причину.
      openChatStage('proofreader');
      return;
    }
    if (!ctx.checkKeyBeforeRun(stageFor('proofreader'))) return;
    await guarded(
      'Корректор: орфография и пунктуация…',
      'Ошибка вычитки текста',
      async () => {
        const checked = await runProofreader(
          currentBook,
          activeChapter.content,
          ctx.streamHandler
        );
        if (checked && checked.trim()) {
          proposals.openTextProposal(
            proposalForAgentRun({
              agentId: 'proofreader',
              agentName: 'Корректор',
              text: checked,
              chapter: activeChapter,
              kind: 'revision',
            })
          );
          showSuccess('Вычитка готова — проверьте предложение');
        } else {
          showError(ctx.emptyOutputMessage('Корректор'));
        }
      }
    );
  };

  // 4. Entity Extractor
  const handleRunExtractor = async () => {
    if (!currentBook || !activeChapter || !activeChapter.content) {
      showError('В выбранной главе нет текста — агенту нечего читать.');
      return;
    }
    // «Мир» в режиме «Внешний чат» больше не ходит в API молча: открывается
    // диалог этапа, как у остальных агентов. Проверка ключа — после канала.
    if (runsInChat('entityExtractor')) {
      openChatStage('entityExtractor');
      return;
    }
    if (!ctx.checkKeyBeforeRun(stageFor('entityExtractor'))) return;
    // Глава — цель применения: фиксируется до вызова, как `WriterTarget`. Дифф
    // применяется в ту главу, по которой получен, даже если автор уже открыл другую.
    const targetChapterId = activeChapter.id;
    const targetContent = activeChapter.content;
    const targetNumber = activeChapter.number;
    await guarded(
      'Хранитель мира…',
      'Ошибка извлечения сущностей',
      async () => {
        const { diff, rejected, meta, repaired } = await runEntityExtractorDetailed(
          currentBook,
          targetContent,
          targetNumber
        );
        recordAgentRun(targetChapterId, 'entityExtractor', 'world');
        setEntityDiff(diff);
        setEntityDiffChapterId(targetChapterId);
        setEntityRejected(rejected);
        setIsDiffOpen(true);
        // Паспорт из того же ответа не пишется до решения автора: диалог диффа
        // спрашивает «применить?» — и «Отмена» должна отменять всё, включая
        // паспорт. Он ждёт в состоянии и уходит тем же действием, что и дифф.
        results.setPendingWorldPassport(
          meta ? { chapterId: targetChapterId, chapterNumber: targetNumber, meta } : null
        );
        showSuccess(
          repaired
            ? 'Ответ «Мира» был восстановлен из оборванного JSON — проверьте список особенно внимательно'
            : meta
              ? 'Изменения мира извлечены — проверьте список (паспорт главы применится вместе с ними)'
              : 'Изменения мира извлечены — проверьте список'
        );
      }
    );
  };

  /**
   * Паспорт главы применяется вместе с диффом «Мира». Отдельного пути записи нет:
   * иначе диалог снова обещал бы отмену, которой не делает.
   */
  const applyPendingWorldPassport = (): boolean => {
    const pending = results.pendingWorldPassport;
    results.setPendingWorldPassport(null);
    if (!pending) return false;
    const book = useBookStore.getState().currentBook;
    if (!book) return false;
    return applyWorldPassport(
      book,
      { id: pending.chapterId },
      pending.meta,
      pending.chapterNumber
    );
  };

  /** Закрытие диалога — отказ от паспорта вместе с диффом. */
  const dropPendingWorldPassport = () => results.setPendingWorldPassport(null);

  // 5. Continuity Checker
  const handleRunContinuity = async () => {
    if (!currentBook || !activeChapter || !activeChapter.content) {
      showError('В выбранной главе нет текста — агенту нечего читать.');
      return;
    }
    // Внешний канал ИИ-проверки: диалог этапа. Локальная проверка ключа не требует
    // и остаётся доступной при выключенном `continuityLlm`.
    if (continuityLlm && runsInChat('continuityChecker')) {
      openChatStage('continuityChecker');
      return;
    }
    // При выключенной ИИ-проверке достаточно локальной: ключ провайдера не нужен.
    if (continuityLlm && !ctx.checkKeyBeforeRun(stageFor('continuityChecker'))) return;
    // Глава проверки фиксируется до вызова: «Исправить выбранное» переписывает ту
    // главу, по которой получены замечания, а не ту, что открыта сейчас.
    const targetChapterId = activeChapter.id;
    const targetContent = activeChapter.content;
    const targetNumber = activeChapter.number;
    const targetVersion = activeChapter.contentUpdatedAt;
    await guarded(
      continuityLlm
        ? 'Контроль непрерывности (Continuity Checker)…'
        : 'Локальная проверка непрерывности…',
      'Ошибка проверки непрерывности',
      async () => {
        const res = await runContinuityChecker(currentBook, targetContent, targetNumber);
        // Обе проверки выключены — этап не выполнялся: ни провенанса, ни отметки
        // шага («Готово» означало бы, что проверка прошла), только диалог с
        // честным состоянием.
        if (res.skipped) {
          setContinuityResult(res);
          setContinuityChapterId(targetChapterId);
          setIsContinuityOpen(true);
          showInfo('Проверки непрерывности выключены — включите их в настройках Библии.');
          return;
        }
        // Сохранённый ответ переживает перезагрузку: ревизию можно повторить по
        // тем же замечаниям без нового вызова. Это не канон, а сырой ответ агента.
        setChapterAnalysisPayload(targetChapterId, {
          continuity: JSON.stringify(res),
          textUpdatedAt: targetVersion,
        });
        // Локальная проверка (без ИИ) — не прогон: в провенанс она не идёт.
        if (continuityLlm) recordAgentRun(targetChapterId, 'continuityChecker', 'analysis');
        setContinuityResult(res);
        setContinuityChapterId(targetChapterId);
        markAnalysisDone('continuityChecker', targetChapterId);
        setIsContinuityOpen(true);
        showSuccess(
          continuityLlm
            ? 'Проверка непрерывности завершена'
            : 'Локальная проверка непрерывности завершена'
        );
      }
    );
  };

  // 6. Beta Reader
  const handleRunBetaReader = async () => {
    if (!currentBook || !activeChapter || !activeChapter.content) {
      showError('В выбранной главе нет текста — агенту нечего читать.');
      return;
    }
    if (runsInChat('betaReader')) {
      openChatStage('betaReader');
      return;
    }
    if (!ctx.checkKeyBeforeRun(stageFor('betaReader'))) return;
    await guarded('Бета-читатель…', 'Ошибка бета-читателя', async () => {
      const feedback = await runBetaReader(currentBook, activeChapter.content, ctx.streamHandler);
      if (feedback && feedback.trim()) {
        recordAgentRun(activeChapter.id, 'betaReader', 'analysis');
        // Ответ беты переживает перезагрузку вместе с книгой (см. `analysisPayload`).
        setChapterAnalysisPayload(activeChapter.id, {
          beta: feedback,
          textUpdatedAt: activeChapter.contentUpdatedAt,
        });
        setBetaFeedback(feedback);
        setBetaChapterId(activeChapter.id);
        markAnalysisDone('betaReader', activeChapter.id);
        setIsCriticOpen(true);
        showSuccess('Отзыв бета-читателя готов');
      } else {
        showError(ctx.emptyOutputMessage('Бета-читатель'));
      }
    });
  };

  // 7. Critic
  const handleRunCritic = async () => {
    if (!currentBook || !activeChapter || !activeChapter.content) {
      showError('В выбранной главе нет текста — агенту нечего читать.');
      return;
    }
    if (runsInChat('critic')) {
      openChatStage('critic');
      return;
    }
    if (!ctx.checkKeyBeforeRun(stageFor('critic'))) return;
    await guarded('Литературный критик…', 'Ошибка критика', async () => {
      const crit = await runCritic(currentBook, activeChapter.content, activeChapter.number);
      recordAgentRun(activeChapter.id, 'critic', 'analysis');
      // Сырой ответ Критика тоже переживает перезагрузку: из него после ревизии
      // собирается тот же «паспорт правок», что и в сессии.
      setChapterAnalysisPayload(activeChapter.id, {
        critic: JSON.stringify(crit),
        textUpdatedAt: activeChapter.contentUpdatedAt,
      });
      // Оценка судьи — часть документа произведения: переживает перезагрузку и
      // питает «Качество по главам». Та же арифметика, что у `qualityBreakdown`.
      useBookStore.getState().setChapterAnalysis(activeChapter.id, chapterAnalysisFromCritique(crit));
      setCritiqueResult(crit);
      setCritiqueChapterId(activeChapter.id);
      setCritiqueTextUpdatedAt(activeChapter.contentUpdatedAt ?? null);
      markAnalysisDone('critic', activeChapter.id);
      setIsCriticOpen(true);
      showSuccess('Критика готова — отметьте замечания для ревизии');
    });
  };

  // 9. Свой агент — ручной запуск по конфигу.
  const handleRunCustomAgent = async (agentId: string) => {
    if (!currentBook) return;
    // Свой агент тоже уважает канал: если у него есть этап книги в «Внешнем
    // чате», открывается диалог этапа, а не вызов API.
    if (runsInChat(agentId)) {
      openChatStage(agentId);
      return;
    }
    const stage = stageFor(agentId);
    if (!ctx.checkKeyBeforeRun(stage)) return;
    // «Мир» своего агента — JSON-дифф и отдельный конвейер проверки цитат.
    // Ручной запуск не должен подменять его текстовым предложением главы.
    if (stage?.kind === 'world') {
      showInfo('Свой агент на этапе «Мир» запускается из этапа или внешнего чата.');
      return;
    }
    const agent = useAgentStore.getState().getConfig(agentId, resolvePromptSetId(currentBook));
    if (!agent) {
      showError(`Свой агент «${agentId}» не найден`);
      return;
    }
    const chapter = activeChapter;
    if (!chapter) {
      showError('Нет активной главы для запуска агента');
      return;
    }
    const stageKind: 'prose' | 'revision' =
      stage?.kind === 'revision' ? 'revision' : 'prose';
    await guarded(`${agent.name}…`, 'Ошибка своего агента', async () => {
      // Блоки входа — тот же `customAgentInputs`, что у пайплайна и чата.
      const output = await runCustomAgent(currentBook, agent, {
        ...customAgentInputs(currentBook, agent, chapter?.number ?? 1, chapter),
        task: agent.customTaskHint,
        onToken: ctx.streamHandler,
      });
      if (!output || !output.trim()) {
        showError(ctx.emptyOutputMessage(agent.name));
        return;
      }
      // План и анализ — не текст главы. Раньше любой свой агент открывался как
      // «Принять текст», и принятие критики затирало прозу.
      if (stage?.kind === 'plan') {
        const { title, plan } = splitPlanTitle(output);
        if (!plan.trim()) {
          showError('Свой агент не вернул план главы');
          return;
        }
        recordAgentRun(chapter?.id ?? '', agentId, 'plan');
        if (chapter) updateChapterPlan(chapter.id, plan);
        if (chapter && title) updateChapterTitle(chapter.id, title, { source: 'ai' });
        showSuccess('План главы от своего агента готов');
        return;
      }
      if (stage?.kind === 'analysis') {
        if (chapter) {
          recordAgentRun(chapter.id, agentId, 'analysis');
          setBetaFeedback(output.trim());
          setBetaChapterId(chapter.id);
          markAnalysisDone(agentId, chapter.id);
          setIsCriticOpen(true);
        }
        showSuccess('Свой агент завершил анализ — проверьте замечания');
        return;
      }
      // Провенанс — при применении: запись прогона рождается только с текстом.
      proposals.openTextProposal(
        proposalForAgentRun({
          agentId,
          agentName: agent.name,
          text: output,
          chapter,
          kind: stageKind,
          markStage:
            stageKind === 'revision' ? { kind: 'revision', agentId } : undefined,
        })
      );
      showSuccess('Свой агент завершил работу — проверьте результат');
    });
  };

  // 10. Ревизор из палитры: собираем «паспорт правок» из уже полученных замечаний.
  const runReviserFromPalette = () => {
    // Все результаты привязаны к своим главам. В один промпт нельзя смешивать
    // критику главы A, бету главы B и непрерывность главы C: паспорт получал
    // замечания, которых в правимом тексте нет.
    const targetId =
      critiqueChapterId ?? continuityChapterId ?? betaChapterId ?? activeChapter?.id ?? null;
    const chapterIds = new Set(
      [critiqueChapterId, continuityChapterId, betaChapterId].filter(
        (id): id is string => !!id
      )
    );
    if (chapterIds.size > 1) {
      showInfo('Замечания относятся к разным главам — в ревизию пойдёт только выбранная.');
    }
    // Тот же сборщик «паспорта правок», что и в авто-режиме: critic + beta + continuity,
    // но только от целевой главы. Если сессия пуста (перезагрузка) — из сохранённых
    // ответов главы, чтобы не платить за повторный анализ.
    const savedChapter = currentBook?.chapters.find(ch => ch.id === targetId);
    const brief = buildPaletteRevisionBrief(
      {
        critique: critiqueChapterId === targetId ? critiqueResult : null,
        beta: betaChapterId === targetId ? betaFeedback : null,
        continuity: continuityChapterId === targetId ? continuityResult : null,
      },
      savedChapter?.analysisPayload
    );
    if (isRevisionBriefEmpty(brief)) {
      showError(
        'Нет замечаний для ревизии: сначала запустите критика, бета-читателя или контроль непрерывности.'
      );
      return;
    }
    // Паспорт собран из замечаний конкретной главы — туда же и ревизия; главу
    // называем вслух, чтобы автор видел, что правится именно она.
    const target = currentBook?.chapters.find(ch => ch.id === targetId);
    if (target) showInfo(`Ревизия главы ${target.number} по замечаниям`);
    void handleRunReviser(buildRevisionSummary(brief), targetId);
  };

  /** Диспетчер команд палитры: запуск агента по id. Во время работы агента игнорируем. */
  const runAgentFromPalette = (agentId: string) => {
    if (ctx.isBusy) return;
    switch (agentId) {
      case 'outliner':
        return void handleRunOutliner();
      case 'writer':
        return void writer.handleRunWriter();
      case 'editor':
        return void handleRunEditor();
      case 'entityExtractor':
        return void handleRunExtractor();
      case 'continuityChecker':
        return void handleRunContinuity();
      case 'betaReader':
        return void handleRunBetaReader();
      case 'critic':
        return void handleRunCritic();
      case 'reviser':
        return runReviserFromPalette();
      case 'proofreader':
        return void handleRunProofreader();
      default:
        return void handleRunCustomAgent(agentId);
    }
  };

  /**
   * «Переписать по выбранным»: глава результата едет явно — замечания
   * принадлежат той главе, по которой получены, а автор мог переключиться.
   */
  const handleApplyRevisionBrief = (
    brief: RevisionBrief,
    chapterId?: string | null,
    remarks?: RevisionRemarkBreakdown
  ) => {
    if (isRevisionBriefEmpty(brief)) return;
    // Главы результата уже нет (удалили, сменилась книга): диалог остаётся
    // открытым — замечания автора не должны исчезнуть вместе с ним.
    if (chapterId && !resolveApplyChapter(useBookStore.getState().currentBook, chapterId)) {
      reportError(new Error(`Глава ${chapterId} для ревизии не найдена`), 'revision:target');
      showError(targetChapterMissingMessage('Мастер ревизии'));
      return;
    }
    setIsCriticOpen(false);
    setIsContinuityOpen(false);
    void handleRunReviser(buildRevisionSummary(brief), chapterId, remarks);
  };

  /**
   * «Переписать по замечаниям» из секции «Стиль главы»: автор отметил фрагменты
   * сам, поэтому замечания идут ревизору одним блоком `[ЗАМЕЧАНИЯ АВТОРА…]`,
   * который собирает сборщик этапа. Сводка здесь — только проверка «есть ли что
   * править»: дублировать те же цитаты пунктами паспорта значило посылать один
   * факт трижды.
   */
  const handleRunReviserByStyle = () => {
    const actualNotes = buildStyleFeedbackSummary(activeChapter?.styleFeedback);
    if (!activeChapter || actualNotes.length === 0) {
      showError('Нет замечаний к стилю: отметьте фрагмент «Плохо» или добавьте заметку.');
      return;
    }
    void handleRunReviser('');
  };

  return {
    // Состояние результатов — одним спредом: второй список тех же полей
    // разошёлся бы с хуком при первой же новой правке.
    ...results,
    revisionReview,
    setRevisionReview,
    // Гейт качества ручной ревизии: вопрос живёт в `useRevisionRun`, диалог —
    // в `WorkspaceDialogs`. Без согласия автора Критик не вызывается.
    qualityGateAsk: revision.qualityGateAsk,
    resolveQualityGate: revision.resolveQualityGate,
    markAnalysisDone,
    markRevisionDone,
    handleRunOutliner,
    handleRunEditor,
    handleRunExtractor,
    applyPendingWorldPassport,
    dropPendingWorldPassport,
    handleRunContinuity,
    handleRunBetaReader,
    handleRunCritic,
    handleRunReviser,
    handleRunCustomAgent,
    runReviserFromPalette,
    runAgentFromPalette,
    handleAcceptRevision: revision.handleAcceptRevision,
    handleKeepRevision: revision.handleKeepRevision,
    handleApplySelectedPatches: revision.handleApplySelectedPatches,
    handleFullRewrite: revision.handleFullRewrite,
    openTextProposal: proposals.openTextProposal,
    handleApplyRevisionBrief,
    handleRunReviserByStyle,
  };
}

export type AgentRunsApi = ReturnType<typeof useAgentRuns>;
