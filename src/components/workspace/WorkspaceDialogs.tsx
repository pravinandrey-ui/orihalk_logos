import { useBookStore } from '../../stores/useBookStore';
import { Book, BookGenerationConfig, Chapter } from '../../types/book';
import { useContinuousGeneration } from '../../hooks/useContinuousGeneration';
import { setStageChannelChoice } from '../../utils/uiPrefs';
import { resolveRunStages, resolveWorldStage, stageMode } from '../../utils/pipelineResolve';
import { estimateWordsToTokens, resolveChapterWordRange } from '../../utils/chapterVolume';
import { DEFAULT_GENERATION_CONFIG } from './generationDefaults';
import { ContinuousGenerationDialog } from './ContinuousGeneration';
import { StageChannelDialog } from './StageChannelDialog';
import { TextProposalDialog } from './TextProposalDialog';
import { ExternalPromptDialog } from './ExternalPromptDialog';
import { RevisionComparisonDialog } from './RevisionComparisonDialog';
import { EntityChangesDialog } from './EntityChangesDialog';
import { ContinuityDrawer } from './ContinuityDrawer';
import { CriticResultDialog } from './CriticResultDialog';
import { QualityGateDialog } from './QualityGateDialog';
import { BookScenarioDialog } from './BookScenarioDialog';
import { FinaleDialog } from './FinaleDialog';
import { BibleFreshnessDialog } from './BibleFreshnessDialog';
import { WorldImpactDialog } from './WorldImpactDialog';
import type { WorldImpactPrompt } from './useWorldImpactPrompt';
import { StyleSelectorModal } from '../style/StyleSelectorModal';
import { StyleRulesDialog } from '../style/StyleRulesDialog';
import { isRevisionBriefEmpty } from '../../types/revision';
import { buildStyleFeedbackSummary } from '../../utils/styleFeedback';
import { resolveApplyChapter } from '../../utils/applyTarget';
import { askConfirm } from '../../utils/confirmAction';
import { AgentRunsApi } from './useAgentRuns';
import { ExternalStageApi } from './useExternalStageFlow';
import { PipelineRunApi } from './usePipelineRun';
import { OutlineAndFinaleApi } from './useOutlineAndFinale';
import { ProposalsApi } from './useProposals';
import { RunContext } from './useRunContext';
import { WriterRunApi } from './useWriterRun';

/** Все диалоги рабочей зоны. Рендерятся поверх, логика живёт в хуках. */
export function WorkspaceDialogs({
  ctx,
  proposals,
  agents,
  external,
  pipeline,
  outline,
  writer,
  book,
  activeChapter,
  hasKey,
  continuous,
  isStyleOpen,
  setIsStyleOpen,
  isRulesOpen,
  setIsRulesOpen,
  rulesSeed,
  worldImpact,
}: {
  ctx: RunContext;
  proposals: ProposalsApi;
  agents: AgentRunsApi;
  external: ExternalStageApi;
  pipeline: PipelineRunApi;
  outline: OutlineAndFinaleApi;
  writer: WriterRunApi;
  book: Book;
  activeChapter: Chapter | undefined;
  hasKey: boolean;
  continuous: ReturnType<typeof useContinuousGeneration>;
  isStyleOpen: boolean;
  setIsStyleOpen: (open: boolean) => void;
  /** «Стилевые правила»: экземпляр диалога один на приложение. */
  isRulesOpen: boolean;
  setIsRulesOpen: (open: boolean) => void;
  /** Формулировка, с карточки которой открыли правила (пункт меню — `undefined`). */
  rulesSeed?: string;
  /** Вопрос Хранителю мира при уходе из окна написания. */
  worldImpact: WorldImpactPrompt;
}) {
  const updateBookStyle = useBookStore(state => state.updateBookStyle);
  const updateGenerationConfig = useBookStore(state => state.updateGenerationConfig);
  const generationConfig = book.generationConfig ?? DEFAULT_GENERATION_CONFIG;
  // Та же настройка объёма, что уйдёт в промпт: автор видит объём и верхнюю
  // оценку ответа API до выбора канала, а не после списания токенов.
  const channelWordRange = resolveChapterWordRange(book);
  const channelApiOutputTokens = estimateWordsToTokens(channelWordRange.max);
  const isRevising = ctx.isBusy && !!ctx.busyAgentName?.includes('Reviser');
  /**
   * Целевая глава открытого предложения. `null` — главы уже нет (удалена,
   * сменилась книга): диалог покажет текст предложения без «текущего» текста,
   * а ошибку автор увидит по клику — молча подставлять активную главу нельзя.
   */
  const proposalChapter = proposals.textProposal
    ? resolveApplyChapter(book, proposals.textProposal.chapterId)
    : null;

  /**
   * Главы результатов одиночных агентов. Резолвятся по id из состояния
   * результата, а не по активной главе: автор мог переключить главу в дереве,
   * пока агент работал, — и диалог обязан говорить о той главе, к которой
   * относятся правки.
   */
  const diffChapter = resolveApplyChapter(book, agents.entityDiffChapterId);
  const continuityChapter = resolveApplyChapter(book, agents.continuityChapterId);
  // Отзыв бета-читателя живёт в той же модалке. Цель — глава критики, иначе
  // глава беты, иначе активная. Показываем только результаты этой главы:
  // критика и бета разных глав не должны смешиваться в одном «паспорте».
  const critiqueTargetId =
    agents.critiqueChapterId ?? agents.betaChapterId ?? activeChapter?.id ?? null;
  const critiqueChapter = resolveApplyChapter(book, critiqueTargetId);
  const critiqueForDialog =
    agents.critiqueChapterId === critiqueTargetId ? agents.critiqueResult : null;
  const betaForDialog =
    agents.betaChapterId === critiqueTargetId ? agents.betaFeedback : null;

  /** Название главы для шапки диалога; `—` — главы уже нет. */
  const chapterTitleOf = (chapter: Chapter | null): string =>
    chapter ? chapter.title?.trim() || `Глава ${chapter.number}` : '—';

  /**
   * Пояснение «правки относятся к другой главе». Отдаём подпись только когда
   * активная глава действительно другая — иначе это шум в шапке.
   */
  const targetNoteOf = (chapter: Chapter | null): string | undefined => {
    if (!chapter || chapter.id === activeChapter?.id) return undefined;
    const title = chapter.title?.trim();
    return title ? `${chapter.number} · ${title}` : String(chapter.number);
  };

  /**
   * Канал прогона не хранится в книге: это решение на один запуск. Иначе
   * `generationConfig.channel` молча перекрывал бы режимы этапов во всех
   * следующих прогонах (и в главной кнопке, и в авто-прогоне).
   */
  const saveBookConfig = (config: BookGenerationConfig) => {
    const { channel: _runChannel, ...bookConfig } = config;
    updateGenerationConfig(bookConfig);
  };

  return (
    <>
      {/* Выбор канала для «Написать текст», когда этап «проза» работает через чат. */}
      <StageChannelDialog
        open={!!external.channelPrompt}
        onOpenChange={next => {
          if (!next) external.setChannelPrompt(null);
        }}
        stageLabel={external.channelPrompt?.stage.label ?? 'Проза'}
        wordRange={channelWordRange}
        apiOutputTokens={channelApiOutputTokens}
        dontAsk={external.channelPrompt?.dontAsk ?? false}
        onDontAskChange={value =>
          external.setChannelPrompt(prompt => (prompt ? { ...prompt, dontAsk: value } : prompt))
        }
        onOpenChat={() => {
          const prompt = external.channelPrompt;
          if (!prompt) return;
          const currentBook = useBookStore.getState().currentBook;
          if (currentBook && prompt.dontAsk) {
            setStageChannelChoice(
              currentBook.id,
              prompt.stage.id,
              'external',
              stageMode(prompt.stage)
            );
          }
          external.openExternalStage(prompt.stage, prompt.index);
          external.setChannelPrompt(null);
        }}
        onRunViaApi={() => {
          const prompt = external.channelPrompt;
          if (!prompt) return;
          const currentBook = useBookStore.getState().currentBook;
          if (currentBook && prompt.dontAsk) {
            setStageChannelChoice(currentBook.id, prompt.stage.id, 'api', stageMode(prompt.stage));
          }
          external.setChannelPrompt(null);
          void writer.runWriterViaApi();
        }}
      />

      {/* Диалог предложения сгенерированного текста. Показывает **целевую** главу
          предложения, а не активную: автор мог переключить главу в дереве, пока
          агент работал. */}
      {proposals.textProposal && (
        <TextProposalDialog
          open={!!proposals.textProposal}
          onOpenChange={open => {
            if (open) return;
            // Случайный Esc/клик мимо не должен уничтожать оплаченный текст.
            void askConfirm({
              title: 'Отклонить предложенный текст?',
              description:
                'Он не записан в главу и больше не будет доступен. Если хотите сохранить — нажмите «Отмена» и выберите «Принять».',
              confirmLabel: 'Отклонить',
              cancelLabel: 'Оставить',
            }).then(confirmed => {
              if (confirmed) proposals.setTextProposal(null);
            });
          }}
          agentName={proposals.textProposal.agentName}
          proposedText={proposals.textProposal.proposedText}
          currentText={proposalChapter?.content || ''}
          chapterTitle={
            proposalChapter
              ? proposalChapter.title || `Глава ${proposalChapter.number}`
              : '—'
          }
          book={book}
          summary={proposals.textProposal.summary}
          continuationSuggestions={proposals.textProposal.continuationSuggestions}
          onAccept={proposals.acceptProposal}
          onReplace={proposals.replaceProposal}
          onAppend={proposals.appendProposal}
          onReject={() => proposals.setTextProposal(null)}
          onUseIdeaForNextChapter={proposals.useIdeaForNextChapter}
          onAddIdeasToCurrentPlan={proposals.addIdeasToCurrentPlan}
        />
      )}

      {/* Диалог ручного выполнения внешнего этапа пайплайна */}
      {external.externalDialog && (
        <ExternalPromptDialog
          // Смена этапа — другой ответ: без `key` состояние ответа/чата
          // переезжало бы в следующий диалог. Черновик при этом живёт снаружи
          // (`responseDraftRef`) и по-прежнему переживает закрытие.
          key={`${external.externalDialog.agentId}:${external.externalDialog.stageIndex}:${
            external.externalDialog.chapterId ?? ''
          }`}
          open
          onClose={() => external.setExternalDialog(null)}
          agentName={external.externalDialog.agentName}
          agentId={external.externalDialog.agentId}
          systemPrompt={external.externalDialog.systemPrompt}
          userPrompt={external.externalDialog.userPrompt}
          responseFormat={external.externalDialog.responseFormat}
          defaultChatId={external.externalDialog.defaultChatId}
          wordRange={resolveChapterWordRange(book)}
          critiqueCount={external.externalDialog.critiqueCount}
          critiqueSources={external.externalDialog.critiqueSources}
          notice={external.externalDialog.notice}
          // Синтетический этап вне пайплайна: продолжать нечего — второй CTA
          // запустил бы чужую цепочку с начала.
          continueLabel={external.externalDialog.adHoc ? null : undefined}
          responseDraftRef={external.externalDraftRef}
          onApply={(parsed, { continuePipeline, prompt }) => {
            const dialog = external.externalDialog;
            if (!dialog) return;
            const applied = external.applyExternalResult(dialog, parsed);
            if (!applied) return;
            external.recordExternalDialogCall(dialog, parsed, prompt);
            external.setExternalDialog(null);
            // Ответ уже в книге — черновик больше не нужен.
            external.resetExternalDraft();
            // Прогон ждёт этот этап: результат уже в книге — снимаем паузу, и
            // движок сам идёт к следующему этапу и главе.
            if (dialog.fromContinuous) {
              continuous.resumeExternal();
              return;
            }
            if (continuePipeline) pipeline.setContinueIndex(dialog.stageIndex + 1);
          }}
        />
      )}

      {/* Диалог сравнения ревизии «до/после» с гейтом качества */}
      {agents.revisionReview && (
        <RevisionComparisonDialog
          open={!!agents.revisionReview}
          onOpenChange={open => {
            if (!open) agents.setRevisionReview(null);
          }}
          agentName="Мастер ревизии"
          chapterTitle={agents.revisionReview.chapterTitle}
          originalText={agents.revisionReview.originalText}
          revisedText={agents.revisionReview.revisedText}
          beforeQuality={agents.revisionReview.before}
          afterQuality={agents.revisionReview.after}
          stats={agents.revisionReview.stats}
          patches={agents.revisionReview.patches}
          integrity={agents.revisionReview.integrity}
          integrityBlocked={agents.revisionReview.integrityBlocked}
          budget={agents.revisionReview.budget}
          prose={agents.revisionReview.prose}
          onAccept={agents.handleAcceptRevision}
          onKeep={agents.handleKeepRevision}
          onApplyPatches={agents.handleApplySelectedPatches}
          onFullRewrite={agents.handleFullRewrite}
        />
      )}

      {/* Гейт качества ручной ревизии: «до/после» — вызовы Критика, поэтому
          сначала согласие автора, а не тихий расход ключа. */}
      {agents.qualityGateAsk && (
        <QualityGateDialog
          open
          chapterNumber={agents.qualityGateAsk.chapterNumber}
          calls={agents.qualityGateAsk.calls}
          onOpenChange={open => {
            // Закрытие без ответа = «без оценки»: ревизия важнее метрики.
            if (!open) agents.resolveQualityGate(false);
          }}
          onDecide={(assess, remember) => agents.resolveQualityGate(assess, remember)}
        />
      )}

      {/* Диалог выбора литературного стиля */}
      <StyleSelectorModal
        open={isStyleOpen}
        onOpenChange={setIsStyleOpen}
        styleConfig={book.styleConfig}
        onSave={updateBookStyle}
      />

      {/* «Стилевые правила» — один экземпляр. Раньше диалог жил в секции «Стиль
          главы» правой панели: на телефоне панель размонтирована, и команда
          открывала ничего. Глава — активная: правила собираются по её замечаниям. */}
      {activeChapter && (
        <StyleRulesDialog
          open={isRulesOpen}
          onOpenChange={setIsRulesOpen}
          book={book}
          chapter={activeChapter}
          seedText={rulesSeed}
        />
      )}

      {/* Диалог настройки непрерывной генерации */}
      <ContinuousGenerationDialog
        open={outline.isGenConfigOpen}
        onOpenChange={open => {
          outline.setIsGenConfigOpen(open);
          if (!open) outline.setGenDefaultChannel(undefined);
        }}
        config={generationConfig}
        book={book}
        hasKey={hasKey}
        defaultChannel={outline.genDefaultChannel}
        onSaveConfig={saveBookConfig}
        onStart={({
          config,
          stageIds,
          chaptersToGenerate,
          startNumber,
          extendTargetTo,
          passAllIdeas,
          skipRevisionWhenClean,
          runDirective,
          stopTokens,
        }) => {
          // Расширение книги подтверждено в диалоге: цель обновляем ДО старта,
          // иначе финализация пошла бы по старой цели.
          if (extendTargetTo !== null) {
            saveBookConfig({ ...config, targetChapterCount: extendTargetTo });
          }
          continuous.start({
            chaptersToGenerate,
            // Старт с первой главы без текста: диалог знает фронтир книги.
            startNumber,
            pauseBetweenChapters: config.pauseBetweenChapters,
            mode: config.dependentMode ? 'dependent' : 'static',
            // Этапы прогона приходят из диалога (фактические этапы пайплайна книги).
            stageIds,
            channel: config.channel,
            // Обещание «не спрашивать про идеи» действует только на этот прогон.
            passAllIdeas,
            // Пропуск ревизии — тоже только на этот прогон и только по галочке.
            skipRevisionWhenClean,
            // Указание на прогон: сессионное влияние, в книгу не пишется.
            runDirective,
            // Лимит токенов — этого прогона: бюджет книги/поле диалога.
            stopTokens,
          });
        }}
      />

      {/* Диалог «Сценарий книги»: охват, режим, сразу писать текст */}
      <BookScenarioDialog
        open={outline.isScenarioOpen}
        onOpenChange={outline.setIsScenarioOpen}
        book={book}
        activeChapterNumber={outline.activeChapterNumber}
        hasKey={hasKey}
        onRun={outline.handleRunBookScenario}
      />

      {/* Диалог «Финализация книги»: режим → план завершения. Аудит — отдельный
          вход из меню «…» (`initialStep="audit"`), третьим шагом он больше не идёт. */}
      <FinaleDialog
        open={outline.isFinaleOpen}
        onOpenChange={outline.setIsFinaleOpen}
        book={book}
        hasKey={hasKey}
        fromContinuous={outline.finaleFromContinuous}
        pendingChapterNumber={continuous.pendingFinale?.chapterNumber ?? undefined}
        initialStep={outline.finaleStep}
        onFinished={outline.handleFinaleFinished}
      />

      {/* Pre-flight: Библия может быть неактуальна */}
      <BibleFreshnessDialog
        open={ctx.isFreshnessOpen}
        onOpenChange={ctx.setIsFreshnessOpen}
        staleChapters={ctx.freshnessChapters}
        worldChannel={ctx.freshnessChannel}
        onOpenWorldStage={() => {
          const currentBook = useBookStore.getState().currentBook;
          const stages = resolveRunStages(currentBook);
          const worldStage = resolveWorldStage(currentBook);
          // Прогон, ради которого проверяли Библию, останавливается: пользователь
          // сначала обновляет мир вручную, иначе следующий этап прочитал бы
          // устаревшую Библию.
          ctx.settleFreshness(false);
          if (worldStage) external.openExternalStage(worldStage, stages.indexOf(worldStage));
        }}
        isUpdating={ctx.isBibleUpdating}
        onUpdateAndContinue={ctx.handleUpdateBibleAndContinue}
        onContinueAnyway={() => ctx.settleFreshness(true)}
        onCancel={() => ctx.settleFreshness(false)}
      />

      {/* Уход из окна написания: «Вы повлияли на мир?» — Хранитель или «Нет». */}
      <WorldImpactDialog prompt={worldImpact} />

      {/* Диалог извлечения сущностей мира. Цель применения — глава результата. */}
      <EntityChangesDialog
        open={agents.isDiffOpen}
        onOpenChange={open => {
          agents.setIsDiffOpen(open);
          // Закрыли без «Применить» — паспорт главы уходит вместе с диффом.
          if (!open) agents.dropPendingWorldPassport();
        }}
        diff={agents.entityDiff}
        rejected={agents.entityRejected}
        chapterContent={diffChapter?.content || ''}
        chapterTitle={chapterTitleOf(diffChapter)}
        targetChapterLabel={targetNoteOf(diffChapter)}
        onApply={diff => {
          pipeline.applyWorldDiff(diff, agents.entityDiffChapterId);
          agents.applyPendingWorldPassport();
        }}
        onApplyAndContinue={diff => {
          pipeline.handleApplyWorldDiffAndContinue(diff, agents.entityDiffChapterId);
          agents.applyPendingWorldPassport();
        }}
      />

      {/* Дровер непрерывности: замечания и правка — одной главы. */}
      <ContinuityDrawer
        open={agents.isContinuityOpen}
        onOpenChange={agents.setIsContinuityOpen}
        result={agents.continuityResult}
        chapterTitle={chapterTitleOf(continuityChapter)}
        chapterNote={targetNoteOf(continuityChapter)}
        onApplyRevision={brief => {
          if (isRevisionBriefEmpty(brief)) return;
          agents.handleApplyRevisionBrief(brief, agents.continuityChapterId);
        }}
        isRevising={isRevising}
      />

      {/* Модалка критики / бета-читателя: замечания и «до/после» — из главы критики. */}
      <CriticResultDialog
        open={agents.isCriticOpen}
        onOpenChange={agents.setIsCriticOpen}
        critique={critiqueForDialog}
        betaFeedback={betaForDialog}
        chapterNote={targetNoteOf(critiqueChapter)}
        styleNotes={buildStyleFeedbackSummary(critiqueChapter?.styleFeedback)}
        // Итог прошлой ревизии: оценки относятся уже к переписанному тексту.
        revisionOutcome={critiqueChapter?.run?.revision ?? null}
        onApplyRevision={(brief, remarks) => {
          if (isRevisionBriefEmpty(brief)) return;
          agents.handleApplyRevisionBrief(brief, critiqueTargetId, remarks);
        }}
        isRevising={isRevising}
      />
    </>
  );
}
