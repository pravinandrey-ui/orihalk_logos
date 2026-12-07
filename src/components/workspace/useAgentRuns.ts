import { type MutableRefObject } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useAgentStore } from '../../stores/useAgentStore';
import { resolvePromptSetId } from '../../data/workTypes';
import { Book, Chapter } from '../../types/book';
import { RevisionBrief, buildRevisionSummary, isRevisionBriefEmpty } from '../../types/revision';
import { buildRevisionBriefFromState } from '../../utils/revisionBrief';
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
    betaFeedback,
    setBetaFeedback,
    setIsCriticOpen,
    critiqueChapterId,
    setCritiqueChapterId,
  } = results;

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
   * Обвязка ручного запуска: занятость → вызов → сброс. Была продублирована в
   * каждом обработчике; ошибку показывает `reportAgentError` (слой выбирает он).
   */
  const guarded = async (busyName: string, errorLabel: string, run: () => Promise<void>) => {
    ctx.setIsBusy(true);
    ctx.setBusyAgentName(busyName);
    try {
      await run();
    } catch (e) {
      ctx.reportAgentError(e, errorLabel);
    } finally {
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
    // Внешний канал ревизии: диалог чата несёт паспорт правок и заметки стиля,
    // поэтому «Переписать по замечаниям» больше не уходит в API молча.
    openRevisionInChat: () =>
      openStageInChat(
        'reviser',
        'Ревизия выполняется бесплатно во внешнем чате — ответ вставите обратно.'
      ),
    // Оценка «до/после» при внешнем Критике: API не вызывается, открываем чат.
    openCriticInChat: () => {
      openStageInChat('critic');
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
    if (!currentBook || !activeChapter) return;
    // Канал этапа важнее привычки: архитектор в чате открывает диалог этапа.
    if (runsInChat('outliner')) {
      openStageInChat('outliner');
      return;
    }
    if (!ctx.checkKeyBeforeRun()) return;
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
        if (title) updateChapterTitle(activeChapter.id, title);
        showSuccess('План главы готов');
      } else {
        showError(ctx.emptyOutputMessage('Архитектор сюжета'));
      }
    });
  };

  // 3. Editor (Стилистический редактор)
  const handleRunEditor = async () => {
    if (!currentBook || !activeChapter || !activeChapter.content) return;
    // Канал этапа важнее привычки: редактор в чате открывает диалог, а не API.
    if (runsInChat('editor')) {
      openStageInChat('editor');
      return;
    }
    if (!ctx.checkKeyBeforeRun()) return;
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

  // 4. Entity Extractor
  const handleRunExtractor = async () => {
    if (!currentBook || !activeChapter || !activeChapter.content) return;
    // «Мир» в режиме «Внешний чат» больше не ходит в API молча: открывается
    // диалог этапа, как у остальных агентов. Проверка ключа — после канала.
    if (runsInChat('entityExtractor')) {
      openStageInChat('entityExtractor');
      return;
    }
    if (!ctx.checkKeyBeforeRun()) return;
    // Глава — цель применения: фиксируется до вызова, как `WriterTarget`. Дифф
    // применяется в ту главу, по которой получен, даже если автор уже открыл другую.
    const targetChapterId = activeChapter.id;
    const targetContent = activeChapter.content;
    const targetNumber = activeChapter.number;
    await guarded(
      'Хранитель мира…',
      'Ошибка извлечения сущностей',
      async () => {
        const { diff, rejected, meta } = await runEntityExtractorDetailed(
          currentBook,
          targetContent,
          targetNumber
        );
        recordAgentRun(targetChapterId, 'entityExtractor', 'world');
        setEntityDiff(diff);
        setEntityDiffChapterId(targetChapterId);
        setEntityRejected(rejected);
        setIsDiffOpen(true);
        // Паспорт из того же ответа пишет тот же писатель, что и у отдельного
        // запроса. «Отмена» в диалоге диффа отменяет записи Библии, но не итог.
        if (meta) {
          showInfo(
            applyWorldPassport(currentBook, { id: targetChapterId }, meta, targetNumber)
              ? 'Паспорт главы обновлён из ответа «Мира»'
              : 'Паспорт главы не применён — проба в очереди'
          );
        }
        showSuccess('Изменения мира извлечены — проверьте список');
      }
    );
  };

  // 5. Continuity Checker
  const handleRunContinuity = async () => {
    if (!currentBook || !activeChapter || !activeChapter.content) return;
    // Внешний канал ИИ-проверки: диалог этапа. Локальная проверка ключа не требует
    // и остаётся доступной при выключенном `continuityLlm`.
    if (continuityLlm && runsInChat('continuityChecker')) {
      openStageInChat('continuityChecker');
      return;
    }
    // При выключенной ИИ-проверке достаточно локальной: ключ провайдера не нужен.
    if (continuityLlm && !ctx.checkKeyBeforeRun()) return;
    // Глава проверки фиксируется до вызова: «Исправить выбранное» переписывает ту
    // главу, по которой получены замечания, а не ту, что открыта сейчас.
    const targetChapterId = activeChapter.id;
    const targetContent = activeChapter.content;
    const targetNumber = activeChapter.number;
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
    if (!currentBook || !activeChapter || !activeChapter.content) return;
    if (runsInChat('betaReader')) {
      openStageInChat('betaReader');
      return;
    }
    if (!ctx.checkKeyBeforeRun()) return;
    await guarded('Бета-читатель…', 'Ошибка бета-читателя', async () => {
      const feedback = await runBetaReader(currentBook, activeChapter.content, ctx.streamHandler);
      if (feedback && feedback.trim()) {
        recordAgentRun(activeChapter.id, 'betaReader', 'analysis');
        setBetaFeedback(feedback);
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
    if (!currentBook || !activeChapter || !activeChapter.content) return;
    if (runsInChat('critic')) {
      openStageInChat('critic');
      return;
    }
    if (!ctx.checkKeyBeforeRun()) return;
    await guarded('Литературный критик…', 'Ошибка критика', async () => {
      const crit = await runCritic(currentBook, activeChapter.content, activeChapter.number);
      recordAgentRun(activeChapter.id, 'critic', 'analysis');
      // Оценка судьи — часть документа произведения: переживает перезагрузку и
      // питает «Качество по главам». Та же арифметика, что у `qualityBreakdown`.
      useBookStore.getState().setChapterAnalysis(activeChapter.id, chapterAnalysisFromCritique(crit));
      setCritiqueResult(crit);
      setCritiqueChapterId(activeChapter.id);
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
      openStageInChat(agentId);
      return;
    }
    if (!ctx.checkKeyBeforeRun()) return;
    const agent = useAgentStore.getState().getConfig(agentId, resolvePromptSetId(currentBook));
    if (!agent) return;
    const chapter = activeChapter;
    // Отметка шага — только агенту, у которого шаг есть в пайплайне, и только в
    // своём виде: иначе свой агент закрывал бы чужой шаг «Готово» без текста.
    const stage = resolveRunStages(currentBook).find(item => item.agentId === agentId);
    const stageKind: 'analysis' | 'revision' =
      stage?.kind === 'analysis' || stage?.kind === 'revision' ? stage.kind : 'analysis';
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
      // Провенанс — при применении: запись прогона рождается только с текстом.
      proposals.openTextProposal(
        proposalForAgentRun({
          agentId,
          agentName: agent.name,
          text: output,
          chapter,
          kind: stageKind,
          markStage:
            stage && stage.kind === stageKind ? { kind: stageKind, agentId } : undefined,
        })
      );
      showSuccess('Свой агент завершил работу — проверьте результат');
    });
  };

  // 10. Ревизор из палитры: собираем «паспорт правок» из уже полученных замечаний.
  const runReviserFromPalette = () => {
    // Тот же сборщик «паспорта правок», что и в авто-режиме: critic + beta + continuity.
    const brief = buildRevisionBriefFromState({
      critique: critiqueResult,
      beta: betaFeedback,
      continuity: continuityResult,
    });
    if (isRevisionBriefEmpty(brief)) {
      showError(
        'Нет замечаний для ревизии: сначала запустите критика, бета-читателя или контроль непрерывности.'
      );
      return;
    }
    // Паспорт собран из замечаний конкретной главы — туда же и ревизия; главу
    // называем вслух, чтобы автор видел, что правится именно она.
    const targetId = critiqueChapterId ?? continuityChapterId;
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
      default:
        return void handleRunCustomAgent(agentId);
    }
  };

  /**
   * «Переписать по выбранным»: глава результата едет явно — замечания
   * принадлежат той главе, по которой получены, а автор мог переключиться.
   */
  const handleApplyRevisionBrief = (brief: RevisionBrief, chapterId?: string | null) => {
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
    void handleRunReviser(buildRevisionSummary(brief), chapterId);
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
    handleRunContinuity,
    handleRunBetaReader,
    handleRunCritic,
    handleRunReviser,
    handleRunCustomAgent,
    runReviserFromPalette,
    runAgentFromPalette,
    handleAcceptRevision: revision.handleAcceptRevision,
    handleKeepRevision: revision.handleKeepRevision,
    handleFullRewrite: revision.handleFullRewrite,
    openTextProposal: proposals.openTextProposal,
    handleApplyRevisionBrief,
    handleRunReviserByStyle,
  };
}

export type AgentRunsApi = ReturnType<typeof useAgentRuns>;
