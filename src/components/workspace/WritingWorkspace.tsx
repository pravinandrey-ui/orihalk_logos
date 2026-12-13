import React, { useEffect, useRef, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { WorkspaceTopRow } from './WorkspaceTopRow';
import { useContinuousGeneration } from '../../hooks/useContinuousGeneration';
import { consumeContinuousAutoStart } from '../../hooks/continuousRunMode';
import { getString, setString } from '../../utils/localStore';
import { STORAGE_KEYS } from '../../utils/storageKeys';
import { stageRequiresContent } from '../../utils/pipelineResolve';
import { toast } from 'sonner';
import { Minimize2 } from 'lucide-react';
import { useRunContext } from './useRunContext';
import { useUiDensity } from '../../hooks/useUiDensity';
import { useProposals } from './useProposals';
import { useWriterRun } from './useWriterRun';
import { useAgentRuns } from './useAgentRuns';
import { useExternalStageFlow } from './useExternalStageFlow';
import { usePipelineRun } from './usePipelineRun';
import { usePipelineView } from './usePipelineView';
import { useOutlineAndFinale } from './useOutlineAndFinale';
import { useWorldImpactPrompt } from './useWorldImpactPrompt';
import { useRunMonitor } from './useRunMonitor';
import { useRunPauseReactions } from './useRunPauseReactions';
import { useWorkspaceCommands } from './useWorkspaceCommands';
import { WorkspaceBody } from './WorkspaceBody';
import { WorkspaceDialogs } from './WorkspaceDialogs';
import { WorkspaceOnboarding } from './WorkspaceOnboarding';
import { WorkspaceErrorBanner } from './WorkspaceErrorBanner';
import { WorkspaceRunStrip } from './WorkspaceRunStrip';
import { EditorDraftBanner } from './EditorDraftBanner';
import { RunSurfaces } from './RunSurfaces';
import { ChapterMetaChatDialog } from './ChapterMetaChatDialog';
import { BookIssuesDialog } from '../analytics/BookIssuesDialog';
import { NarrativeGraphDialog } from './narrative/NarrativeGraphDialog';
import { ChapterIllustrationsDialog } from './ChapterIllustrationsDialog';
import { TextProposalState, WriterChannelBridge } from './workspaceTypes';
import { useRunTitleBadge } from '../../hooks/useRunTitleBadge';
import { useRunDigest } from '../../hooks/useRunDigest';
import { describeRunPause } from '../../utils/runTitle';
import { getRunPrefs } from '../../utils/uiPrefs';
import { isQuietNow } from '../../utils/runNotifications';
import { sendRunNotification } from '../../utils/runBrowserNotify';

interface WritingWorkspaceProps {
  onOpenApiSettings: () => void;
  /** Открыть журнал вызовов из живого оверлея. */
  onOpenApiStats?: () => void;
  zenMode: boolean;
  onToggleZen: () => void;
  /**
   * Сигнал «открыть выбор стиля авторов» от страницы (команда
   * `open-style-selector`). Счётчик, а не флаг: повторный запрос тоже открывает
   * диалог. Второй экземпляр `StyleSelectorModal` не монтируется — диалог живёт
   * только здесь.
   */
  openStyleSignal?: number;
}

/**
 * Рабочая зона — композиция: поведение собирается из хуков
 * (`useRunContext` → `useProposals` → `useWriterRun` → `useAgentRuns` →
 * `useExternalStageFlow` → `useOutlineAndFinale`), разметка — из
 * `WorkspaceBody`/`WorkspaceDialogs`. Здесь остаются только склейка, эффекты
 * (хоткей, шина команд, ожидания прогона) и верхняя строка 48px.
 */
const WritingWorkspaceComponent: React.FC<WritingWorkspaceProps> = ({
  onOpenApiSettings,
  onOpenApiStats,
  zenMode,
  onToggleZen,
  openStyleSignal = 0,
}) => {
  const currentBook = useBookStore(state => state.currentBook);
  const activeChapterId = useBookStore(state => state.activeChapterId);

  const activeChapter = currentBook
    ? currentBook.chapters.find(ch => ch.id === activeChapterId) || currentBook.chapters[0]
    : undefined;

  // Плотность устройства: на телефоне во время прогона верх рабочей зоны
  // компактный. Порог ширины здесь не проверяется — это слот, а не медиа-запрос.
  const { isCompact } = useUiDensity();
  /**
   * Мост «прогон → предложение текста»: `useProposals` создаётся ниже, а
   * прогон должен показать ответ ревизии, который нельзя применить молча.
   * Ref сохраняет актуальный обработчик, не пересоздавая хук прогона.
   */
  const revisionProposalBridge = useRef<((proposal: TextProposalState) => void) | null>(null);
  // Непрерывная генерация всей книги.
  const continuous = useContinuousGeneration({
    onRevisionProposal: proposal => revisionProposalBridge.current?.(proposal),
  });
  /**
   * Каналы, которые работают, когда вкладка свёрнута: заголовок, бейдж и (по
   * тумблеру) браузерное уведомление о паузе. Живут здесь, а не в доке: док в
   * zen-режиме не смонтирован, а подпись вкладки нужна всегда.
   */
  const pauseLabel = describeRunPause({
    pendingCritique: continuous.pendingCritique,
    pendingQualityGate: continuous.pendingQualityGate,
    pendingChapterMeta: continuous.pendingChapterMeta,
    pendingIdeas: continuous.pendingIdeas,
    pendingPlan: continuous.pendingPlan,
    awaitingContinue: continuous.awaitingContinue,
    pendingFinale: continuous.pendingFinale,
    pendingExternalStage: continuous.pendingExternalStage,
    chapterNumber: continuous.progress?.chapterNumber ?? null,
  });
  const stoppedChapters = continuous.progress
    ? continuous.progress.timeline.filter(row => row.status === 'done').length
    : 0;

  useRunTitleBadge({
    running: continuous.isRunning,
    chapterIndex: continuous.progress?.chapterIndex ?? null,
    totalChapters: continuous.progress?.totalChapters ?? null,
    stepLabel: continuous.progress?.stepLabel ?? null,
    pauseLabel,
    stoppedChapters: continuous.progress && !continuous.isRunning ? stoppedChapters : undefined,
  });

  // Сводка «пока вас не было» — только пока прогон жив.
  const digest = useRunDigest(continuous.isRunning);

  // Окно прогона: открывается само на старте, на новой паузе и на сводке;
  // полоса `h-12` — его свёрнутое состояние (см. `useRunMonitor`).
  const monitor = useRunMonitor(continuous, digest.digest, !zenMode);
  // Сеттер `useState` стабилен, но в зависимостях эффекта нужна именно функция:
  // эффект по-прежнему срабатывает только на смену `zenMode`.
  const setRunMonitorOpen = monitor.setOpen;

  // Вход в режим фокусировки закрывает окно: иначе оно перекрывает текст, ради
  // которого режим и включали. Единственный индикатор там — `ZenRunHud`.
  useEffect(() => {
    if (zenMode) setRunMonitorOpen(false);
  }, [zenMode, setRunMonitorOpen]);

  // Фоновое уведомление — по паузе, а не по прогрессу, и только один раз на паузу.
  const notifiedPauseRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pauseLabel) {
      notifiedPauseRef.current = null;
      return;
    }
    if (notifiedPauseRef.current === pauseLabel) return;
    notifiedPauseRef.current = pauseLabel;
    const prefs = getRunPrefs();
    if (!prefs.notifyWhenHidden || isQuietNow(prefs.muteUntil)) return;
    sendRunNotification({ body: `Прогон ждёт решения: ${pauseLabel}`, tag: pauseLabel });
  }, [pauseLabel]);

  /** Глава прогона → редактор: вкладка «Текст главы» в доке не уводит из прогона. */
  const openChapterByNumber = (chapterNumber: number) => {
    const chapter = useBookStore
      .getState()
      .currentBook?.chapters.find(row => row.number === chapterNumber);
    if (chapter) useBookStore.getState().setActiveChapter(chapter.id);
  };

  const ctx = useRunContext();
  const book = { currentBook, activeChapter };

  /**
   * Мост «проза → внешний контур»: маршрутизатор главного CTA должен уметь
   * открыть внешний этап, а внешний контур создаётся позже.
   */
  const channelBridge = useRef<WriterChannelBridge | null>(null);

  // Предложения текста больше не зависят от открытой главы: цель записи — та
  // глава, для которой запускался агент (`TextProposalState.chapterId`).
  const proposals = useProposals(ctx);
  revisionProposalBridge.current = proposals.openTextProposal;
  const writer = useWriterRun({ ctx, proposals, book, bridge: channelBridge });
  const agents = useAgentRuns({ ctx, proposals, writer, book, bridge: channelBridge });
  const external = useExternalStageFlow({
    agents,
    book,
    continuous,
    // Текст из чата меняет главу так же, как API-прогон: диалог свежести Библии
    // должен предлагаться и здесь.
    onTextWritten: ctx.triggerBibleFreshnessAfterWrite,
  });
  const pipeline = usePipelineRun({ agents, writer, external, book, continuous });
  const outline = useOutlineAndFinale({ ctx, external, book, continuous });

  /**
   * Вопрос Хранителю мира при уходе из зоны. Guard регистрируется здесь, а
   * спрашивает его `Index` через `changeTab` — поэтому «Да» возвращает автора в
   * зону и запускает «Мир», а «Нет» просто отпускает вкладку.
   */
  const worldImpact = useWorldImpactPrompt({
    isRunning: ctx.isBusy || continuous.isRunning,
    // «Да, обновить Библию» — решение уже принято в диалоге.
    onRunWorld: stageId => pipeline.handleRunStage(stageId, undefined, { skipConfirm: true }),
  });

  // Фактический канал прогона (`undefined` вне прогона): режимы этапов и текущий
  // этап показывают то, что произойдёт по клику, а не настройку книги.
  const runChannel = continuous.isRunning ? continuous.progress?.channel : undefined;

  // Один источник «текущего этапа»: его читают и степпер, и главная кнопка.
  const pipelineView = usePipelineView({
    runStages: external.runStages,
    book: currentBook,
    activeChapter,
    runChannel,
    // Пауза прогона на паспорте главы: строка этапов не молчит о причине.
    pendingAgentId: continuous.pendingChapterMeta ? 'chapterMeta' : null,
  });
  const currentStage = pipelineView.currentStage;
  // Тот же гейт, что у пунктов меню «Анализ»: мир/проверки/ревизия работают по
  // написанной главе, план и проза — без неё.
  const canRunCurrentStage =
    !!currentStage &&
    (!stageRequiresContent(currentStage.kind) || !!activeChapter?.content?.trim());

  channelBridge.current = {
    openExternalStage: external.openExternalStage,
    setChannelPrompt: external.setChannelPrompt,
  };

  const [isStyleOpen, setIsStyleOpen] = useState(false);
  /**
   * «Правила стиля»: диалог один и живёт здесь, как и выбор стиля авторов.
   * Входы разные (пункт меню «…», «Собрать правила стиля», «В стиль книги» у
   * карточки метки), а экземпляр обязан быть один — поэтому команда, а не
   * копия диалога в правой панели (на телефоне она в `Sheet` и размонтирована).
   */
  const [isRulesOpen, setIsRulesOpen] = useState(false);
  const [rulesSeed, setRulesSeed] = useState<string | undefined>(undefined);
  /**
   * Чат-паспорт главы: открывается командой (тост после внешней прозы и пункт в
   * «Контексте главы»). `chapterId` внутри — глава, к которой относится паспорт.
   */
  const [metaChatChapterId, setMetaChatChapterId] = useState<string | null>(null);
  /**
   * «Причины» в диалоге: быстрый вход к причинам прямо из рабочей зоны.
   * Состояние — здесь, диалог один.
   */
  const [isIssuesOpen, setIsIssuesOpen] = useState(false);
  /**
   * «Граф сюжета»: пункт меню «…» открывает диалог, который живёт здесь, а не в
   * правой панели. Панель сворачивается и в узком окне уезжает в лист — вход в
   * нелинейность не должен исчезать вместе с ней.
   */
  const [isNarrativeOpen, setIsNarrativeOpen] = useState(false);
  /**
   * «Иллюстрации главы»: пункт меню «…». Раньше это был раздел правой полосы —
   * редкое книжное действие не заслуживает колонки 288px.
   */
  const [isIllustrationsOpen, setIsIllustrationsOpen] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(
    () => getString(STORAGE_KEYS.workspaceOnboarded) !== '1'
  );

  useEffect(() => {
    if (currentBook && consumeContinuousAutoStart()) {
      continuous.start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentBook?.id]);

  /**
   * Паузы прогона (внешний этап, паспорт главы, финал) открывают свои диалоги
   * **один раз на сигнал**: сам маркер ожидания снимает решение автора, а не
   * закрытие окна (`useRunPauseReactions`).
   */
  useRunPauseReactions({
    continuous,
    onWatchExternalStage: external.handlePendingExternalStage,
    onOpenMetaChat: setMetaChatChapterId,
    onCloseMetaChat: () => setMetaChatChapterId(null),
    onPlanFinale: () => outline.openFinale('mode', true),
  });

  // Ненавязчивый тост об отсутствии ключа вместо постоянного баннера.
  useEffect(() => {
    if (ctx.hasKey) return;
    if (getString(STORAGE_KEYS.apiKeyToastShown, 'session') === '1') return;
    setString(STORAGE_KEYS.apiKeyToastShown, '1', 'session');
    toast(`Ключ API для ${ctx.primary.provider.toUpperCase()} не задан`, {
      description: 'ИИ-агенты станут доступны после ввода ключа в настройках профиля.',
      action: { label: 'Ввести ключ', onClick: () => onOpenApiSettings() },
      duration: 8000,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.hasKey, ctx.primary.provider]);

  /**
   * Два входа — хоткей `Cmd/Ctrl+Enter` и шина команд — живут в своём хуке:
   * мишени идут объектом и защёлкиваются, подписка одна на жизнь зоны.
   */
  useWorkspaceCommands({
    // Тот же маршрутизатор, что у главной кнопки; нет текущего этапа (глава
    // завершена) — хоткей объясняет это, а не запускает «План».
    runStage: () => {
      if (ctx.isBusy) return;
      if (currentStage && !canRunCurrentStage) return;
      pipeline.runCurrentStage(currentStage, pipelineView.sessionChannel);
    },
    runAgent: agents.runAgentFromPalette,
    // Ручной вход из карточки «Арки и финал»: прогон финализацию не ждёт.
    openFinale: step => outline.openFinale(step, false),
    openStyleSelector: () => setIsStyleOpen(true),
    openStyleRules: seedText => {
      setRulesSeed(seedText);
      setIsRulesOpen(true);
    },
    rewriteByStyleNotes: agents.handleRunReviserByStyle,
    openChapterMetaChat: chapterId => setMetaChatChapterId(chapterId),
    openBookIssues: () => setIsIssuesOpen(true),
  });

  // Сигнал от страницы (команда пришла, когда рабочая зона была размонтирована).
  useEffect(() => {
    if (openStyleSignal > 0) setIsStyleOpen(true);
  }, [openStyleSignal]);

  /**
   * Автопродолжение пайплайна после применения внешнего результата. Шагаем по
   * одному этапу за рендер: так каждый обработчик видит уже обновлённую книгу
   * (индекс двигает сам обработчик через `continueStepRef`).
   */
  useEffect(() => {
    if (pipeline.continueIndex === null) return;
    const index = pipeline.continueIndex;
    pipeline.setContinueIndex(null);
    pipeline.continueStepRef.current?.(index);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pipeline.continueIndex]);

  if (!currentBook) {
    return (
      <div className="flex flex-1 items-center justify-center p-16 text-center text-sm text-muted-foreground">
        Выберите книгу в менеджере проектов, чтобы начать работу.
      </div>
    );
  }

  const dismissOnboarding = () => {
    setShowOnboarding(false);
    setString(STORAGE_KEYS.workspaceOnboarded, '1');
  };

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white dark:bg-zinc-950">
      {/* Плавающая кнопка выхода из режима фокусировки */}
      {zenMode && (
        <button
          onClick={onToggleZen}
          className="fixed right-4 top-4 z-50 flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white/90 px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur transition-colors hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900/90 dark:text-muted-foreground dark:hover:text-zinc-100"
        >
          <Minimize2 className="h-3.5 w-3.5" />
          Выйти из фокуса
        </button>
      )}

      {/* Контекстная панель инструментов ИИ. Это шапка редакторской колонки:
          `WorkspaceTopRow` рендерит строку inline, на одной высоте с шапками
          дерева и правой области. В zen-режиме строки нет. */}
      {!zenMode && (
        <WorkspaceTopRow
          pipeline={pipelineView}
          activeChapter={activeChapter}
          canRunCurrentStage={canRunCurrentStage}
          // Канал главной кнопки — сегмент `Пайплайн | API | Чат`, одно значение сессии.
          onRunCurrentStage={() =>
            pipeline.runCurrentStage(currentStage, pipelineView.sessionChannel)
          }
          onOpenBookScenario={() => outline.setIsScenarioOpen(true)}
          onOpenNarrativeGraph={() => setIsNarrativeOpen(true)}
          onOpenIllustrations={() => setIsIllustrationsOpen(true)}
          onRunCustomAgent={agents.handleRunCustomAgent}
          onOpenStyleSelector={() => setIsStyleOpen(true)}
          onOpenFinale={() => outline.openFinale('mode', !!continuous.pendingFinale)}
          onOpenFinaleAudit={() => outline.openFinale('audit', !!continuous.pendingFinale)}
          hasKey={ctx.hasKey}
          onOpenGenSettings={() => outline.openGenSettings(pipelineView.genSettingsChannel)}
          isBusy={ctx.isBusy}
          hasContent={!!activeChapter?.content?.trim()}
          hasPlan={!!activeChapter?.plan?.trim()}
          compactDuringRun={isCompact && continuous.isRunning}
        />
      )}

      {/* Полоса под верхней строкой: занятость одиночного агента и причины главы.
          Прогресс и пауза прогона живут в доке снизу, остановка запроса — в
          плашке активности: один факт и одно действие — одно место. */}
      {!zenMode && (
        <WorkspaceRunStrip
          isBusy={ctx.isBusy}
          busyAgentName={ctx.busyAgentName}
          activeChapterId={activeChapter?.id ?? null}
        />
      )}

      {/* Щит восстановления: черновик открытой главы после сбоя. Показывается и
          в фокусе — потерянный текст важнее чистоты zen-режима. */}
      {activeChapter && <EditorDraftBanner bookId={currentBook.id} chapter={activeChapter} />}

      {/* Служебные полосы — тоже ПОД верхней строкой: ошибка агента и подсказка
          онбординга не сдвигают линию правой панели. */}
      {!zenMode && ctx.agentError && (
        <WorkspaceErrorBanner message={ctx.agentError} onDismiss={() => ctx.setAgentError(null)} />
      )}

      {!zenMode && showOnboarding && (
        <WorkspaceOnboarding
          onDismiss={dismissOnboarding}
          hasKey={ctx.hasKey}
          onOpenApiSettings={onOpenApiSettings}
        />
      )}

      <WorkspaceBody
        activeChapter={activeChapter}
        zenMode={zenMode}
        onOpenApiStats={onOpenApiStats}
      />

      {/* Один прогон — три входа: полоса снизу, окно и капсула HUD в фокусе.
          Состояние одно (`monitor`), поэтому «развернуть» везде открывает одно
          и то же окно, а закрытие окна прогон не останавливает. */}
      <RunSurfaces
        continuous={continuous}
        book={currentBook}
        hasKey={ctx.hasKey}
        monitor={monitor}
        zenMode={zenMode}
        pauseLabel={pauseLabel}
        digest={digest.digest}
        onDismissDigest={digest.dismiss}
        onOpenFinale={() => {
          // Переход «окно → диалог» делает вызывающий: в один момент времени на
          // экране одна модалка, иначе диалог финала встаёт поверх окна прогона.
          monitor.setOpen(false);
          outline.openFinale('mode', !!continuous.pendingFinale);
        }}
        onOpenExternal={() => {
          monitor.setOpen(false);
          external.handleReopenPendingExternalStage();
        }}
        onOpenChapterInEditor={openChapterByNumber}
      />

      <WorkspaceDialogs
        ctx={ctx}
        proposals={proposals}
        agents={agents}
        external={external}
        pipeline={pipeline}
        outline={outline}
        writer={writer}
        book={currentBook}
        activeChapter={activeChapter}
        hasKey={ctx.hasKey}
        continuous={continuous}
        isStyleOpen={isStyleOpen}
        setIsStyleOpen={setIsStyleOpen}
        isRulesOpen={isRulesOpen}
        setIsRulesOpen={open => {
          setIsRulesOpen(open);
          // Закрытие диалога снимает «пункт с карточки»: следующее открытие из
          // меню не должно отмечать вчерашнюю формулировку.
          if (!open) setRulesSeed(undefined);
        }}
        rulesSeed={rulesSeed}
        worldImpact={worldImpact.prompt}
      />

      {/* «Причины»: тот же реестр, что в Аналитике, но поверх рабочей зоны. */}
      <BookIssuesDialog
        open={isIssuesOpen}
        onOpenChange={setIsIssuesOpen}
        book={currentBook}
      />

      {/* «Граф сюжета» — единственный вход в нелинейность. Экземпляр один:
          пункт меню «…» только переключает `open`. */}
      <NarrativeGraphDialog open={isNarrativeOpen} onOpenChange={setIsNarrativeOpen} />

      {/* «Иллюстрации главы» — тем же путём, что «Граф сюжета»: вход в меню «…»,
          экземпляр один. */}
      <ChapterIllustrationsDialog
        open={isIllustrationsOpen}
        onOpenChange={setIsIllustrationsOpen}
      />

      {/* Чат-паспорт: команда приходит из тоста после внешней прозы и из
          «Контекста главы», диалог живёт здесь — экземпляр один. Прогон,
          вставший на паспорте, открывает тот же диалог с плашкой паузы. */}
      <ChapterMetaChatDialog
        chapterId={metaChatChapterId}
        onClose={() => {
          // Крестик диалога — «вернуться к паспорту позже», а не «остановить
          // прогон»: пауза остаётся, чипс «Паспорт главы» — в доке. Останавливает
          // только кнопка «Остановить прогон» внутри диалога (`runPause.onStop`).
          setMetaChatChapterId(null);
        }}
        runPause={
          continuous.pendingChapterMeta
            ? {
                chapterNumber: continuous.pendingChapterMeta.chapterNumber,
                reason: continuous.pendingChapterMeta.reason,
                onResolve: choice => continuous.resumeChapterMeta(choice),
                onStop: continuous.stop,
              }
            : null
        }
      />
    </div>
  );
};

/** Тяжёлое дерево редактора: не перерисовываем при изменении локального UI-состояния страницы. */
export const WritingWorkspace = React.memo(WritingWorkspaceComponent);
