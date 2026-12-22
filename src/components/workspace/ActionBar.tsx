import React from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { Chapter } from '../../types/book';
import { ChapterIndicator } from './ChapterIndicator';
import { ContinuousRunButton } from './ContinuousRunButton';
import { PipelineStepper } from './PipelineStepper';
import { StageChannelSwitch } from './StageChannelSwitch';
import { ActionBarMenu } from './ActionBarMenu';
import { WORKSPACE_TOP_ROW, WORKSPACE_TOP_ROW_BORDER } from './workspaceChrome';
import { ASSIST_NO_CONTINUOUS_HINT } from './assistHint';
import { assessFinaleDistance, formatFinaleDistance } from '../../utils/finaleControl';
import { isAssistantBook, isSelfWritingBook } from '../../utils/pipelineResolve';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { EXTERNAL_CHAT } from '../icons/semantics';
import { DEFAULT_EXTERNAL_CHAT_ID, getExternalChat } from '../../data/externalChats';
import { useEmbeddedChatStore } from '../../stores/useEmbeddedChatStore';
import { getDesktopChatBridge } from '../../utils/desktopChat';
import { openExternalChat } from '../../utils/chatOpen';
import { getString } from '../../utils/localStore';
import { getLastCustomChatUrl } from '../../utils/uiPrefs';
import { STORAGE_KEYS } from '../../utils/storageKeys';
import type { PipelineView } from './workspaceTypes';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';
import { EditorTopToolbar, type EditorToolbarActions } from './FormatRail';

/** Тонкий разделитель смысловых зон строки. */
const Divider: React.FC = () => (
  <span
    aria-hidden
    className="mx-0.5 hidden h-4 w-px shrink-0 bg-zinc-200 md:block dark:bg-zinc-800"
  />
);

/**
 * Индикатор скрытой прокрутки чипов этапов. На телефоне полоса спрятана (см.
 * `scrollbar-none`), поэтому видимый край — затухание — показывает, что ряд
 * продолжается. На десктопе ряд не прокручивается, и подсказка не рисуется.
 */
function useScrollEdges() {
  const ref = React.useRef<HTMLDivElement>(null);
  const [edges, setEdges] = React.useState({ start: false, end: false });

  React.useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const max = element.scrollWidth - element.clientWidth;
      const next = {
        start: element.scrollLeft > 2,
        end: max > 2 && element.scrollLeft < max - 2,
      };
      setEdges(previous =>
        previous.start === next.start && previous.end === next.end ? previous : next
      );
    };
    update();
    element.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    const mutations = new MutationObserver(update);
    mutations.observe(element, { childList: true, subtree: true, characterData: true });
    return () => {
      element.removeEventListener('scroll', update);
      observer.disconnect();
      mutations.disconnect();
    };
  }, []);

  return { ref, edges };
}

export interface ActionBarProps {
  /** Статусы, чипсы, режимы, текущий этап и канал — всё из одного `usePipelineView`. */
  pipeline: PipelineView;
  /** Активная глава: номер и статус сохранения в левой зоне. */
  activeChapter: Chapter | undefined;
  /** Этап требует текста главы, а его нет — главная кнопка гаснет с пояснением. */
  canRunCurrentStage: boolean;
  /** Запуск текущего этапа: единственный вход запуска в рабочей зоне. */
  onRunCurrentStage: () => void;
  /** Диалог «Непрерывная генерация» (канал предвыбран из переключателя). */
  onOpenGenSettings: () => void;
  onOpenStyleSelector?: () => void;
  /** «Генерация»: сценарий книги (режим глав выбирается внутри диалога). */
  onOpenBookScenario: () => void;
  /** Граф сюжета — пункт меню «…» (диалог живёт в рабочей зоне). */
  onOpenNarrativeGraph: () => void;
  /** Иллюстрации главы — пункт меню «…» (диалог живёт в рабочей зоне). */
  onOpenIllustrations: () => void;
  /** Запуск своего агента вручную. */
  onRunCustomAgent: (agentId: string) => void;
  /** Открыть диалог «Финализация книги» (выбор режима и план завершения). */
  onOpenFinale: () => void;
  /** Открыть панель аудита финала. */
  onOpenFinaleAudit: () => void;
  hasKey: boolean;
  isBusy: boolean;
  hasContent: boolean;
  hasPlan: boolean;
  /**
   * Телефон + идёт прогон: строка остаётся `h-12`, но канал и чипсы этапов
   * уезжают в «…», а средняя зона остаётся **пустой**. Прогресс прогона в это
   * время живёт в одном месте — в полосе снизу (`RunDock`): её подпись видна на
   * телефоне целиком, и вторая копия строки «Прогон · глава 2/5 · Текст» в этой
   * строке была тем же фактом в двух местах одного кадра.
   * Решение принимает плотность устройства (`useUiDensity().isCompact`), а не
   * порог ширины.
   */
  compactDuringRun?: boolean;
  /** Режим сравнения двух глав открыт: пункт меню меняет подпись на «Выйти». */
  compareOpen?: boolean;
  onToggleCompare?: () => void;
  /** Действия редактора для встроенной панели форматирования. */
  editorActionsRef?: React.MutableRefObject<EditorToolbarActions | null>;
  /** Показывать инструменты правки в этой же строке (широкий экран). */
  showEditorToolbar?: boolean;
}

/**
 * Верхняя строка рабочей зоны — ровно 48px. Все контролы строки одной высоты
 * (`h-7`, 28px): чипсы, сегмент канала, иконочные кнопки и «…» — ни один кластер
 * не выглядит крупнее пайплайна:
 *
 * ```
 * Глава 3 · ✓ Сохранено │ [⏩] [Пайплайн|API|Чат] [План✓] [Текст] [✎ Мир●] [▾] │ […]
 *                                                          ↑ текущий этап = кнопка запуска
 * ```
 *
 *  - слева — `ChapterIndicator` (номер главы и статус автосохранения);
 *  - затем — непрерывная генерация и канал ручного запуска;
 *  - гибкий распор, и у «…» — чипсы пайплайна: **текущий чипс и есть главная
 *    кнопка**, остальные только навигация. Отдельного CTA в строке нет: второе
 *    действие запуска означало бы второй способ потратить токены;
 *  - крайний справа — меню «…» со всем вторичным.
 *
 * Строка — **шапка редакторской колонки**: `WorkspaceTopRow` рендерит её
 * inline, без портала. Её высота и нижняя линия совпадают с шапками дерева и
 * правой области, поэтому верх читается одной непрерывной строкой. Zen-режим
 * рисует строку на месте и остаётся фокусировкой.
 *
 * Состояние прогона и занятость сюда не входят: их рисует `WorkspaceRunStrip`
 * под строкой, чтобы шапка не прыгала по высоте.
 */
export const ActionBar: React.FC<ActionBarProps> = ({
  pipeline,
  activeChapter,
  canRunCurrentStage,
  onRunCurrentStage,
  onOpenGenSettings,
  onOpenStyleSelector,
  onOpenBookScenario,
  onOpenNarrativeGraph,
  onOpenIllustrations,
  onRunCustomAgent,
  onOpenFinale,
  onOpenFinaleAudit,
  hasKey,
  isBusy,
  hasContent,
  hasPlan,
  compactDuringRun = false,
  compareOpen = false,
  onToggleCompare,
  editorActionsRef,
  showEditorToolbar = false,
}) => {
  const currentBook = useBookStore(state => state.currentBook);
  // Остаток до финала — контекст «Непрерывной генерации» (title и тултип).
  const finaleHint = currentBook
    ? formatFinaleDistance(assessFinaleDistance(currentBook))
    : null;
  // Контур «Я пишу сам»: текст пишет автор, поэтому непрерывного прогона нет.
  // Бейдж объясняет, почему в строке нет кнопки «написать главу».
  const assistantOnly = isAssistantBook(currentBook);
  const { showAi } = useInterfaceMode();
  // Чистый авторский режим: строка становится минимальной, пока автор сам не
  // раскроет помощников или не запустит прогон.
  const [helpersRevealed, setHelpersRevealed] = React.useState(false);
  const soloAuthor =
    !showAi || (isSelfWritingBook(currentBook) && !helpersRevealed && !isBusy);
  const chatId = useEmbeddedChatStore(state => state.chatId);
  const chatExpanded = useEmbeddedChatStore(state => state.expanded);
  const openChat = useEmbeddedChatStore(state => state.open);
  const openCustomChat = useEmbeddedChatStore(state => state.openCustom);
  const collapseChat = useEmbeddedChatStore(state => state.collapse);
  const expandChat = useEmbeddedChatStore(state => state.expand);
  const chatOpen = Boolean(chatId && chatExpanded);
  const { ref: stepsRef, edges } = useScrollEdges();

  const handleChat = () => {
    if (chatId) {
      if (chatExpanded) collapseChat();
      else expandChat();
      return;
    }
    const remembered = getString(STORAGE_KEYS.externalFavoriteChat) || DEFAULT_EXTERNAL_CHAT_ID;
    if (!getDesktopChatBridge()) {
      void openExternalChat(remembered === 'custom' ? DEFAULT_EXTERNAL_CHAT_ID : remembered);
      return;
    }
    if (remembered === 'custom') {
      const custom = getLastCustomChatUrl();
      if (custom) {
        void openCustomChat(custom);
        return;
      }
    }
    const chat = getExternalChat(remembered);
    void openChat(chat.id);
  };

  const toolbarProps = {
    onFormat: (mark: Parameters<EditorToolbarActions['onFormat']>[0]) =>
      editorActionsRef?.current?.onFormat(mark),
    onInsertImage: () => editorActionsRef?.current?.onInsertImage?.(),
    onEpigraph: () => editorActionsRef?.current?.onEpigraph?.(),
    onAddNote: () => editorActionsRef?.current?.onAddNote?.(),
  };

  if (soloAuthor) {
    return (
      <div
        data-testid="action-bar"
        className={cn(
          'flex min-w-0 shrink-0 items-center gap-2 overflow-hidden px-3 sm:px-4 phone:gap-1.5 phone:px-2',
          WORKSPACE_TOP_ROW,
          WORKSPACE_TOP_ROW_BORDER
        )}
      >
        <div className="flex min-w-0 shrink-0 items-center gap-2">
          <ChapterIndicator chapter={activeChapter} />
        </div>
        {showEditorToolbar && activeChapter ? (
          <>
            <Divider />
            <div
              className="min-w-0 flex-1 overflow-x-auto scrollbar-none"
              data-testid="action-bar-editor-tools"
            >
              <EditorTopToolbar {...toolbarProps} variant="bar" />
            </div>
          </>
        ) : (
          <div className="min-w-0 flex-1" />
        )}
        <div className="flex shrink-0 items-center gap-0.5">
          <ActionBarMenu
            chapterId={activeChapter?.id ?? null}
            hasPlan={hasPlan}
            hasContent={hasContent}
            isBusy={isBusy}
            stages={pipeline.steps}
            sessionChannel={pipeline.sessionChannel}
            hasKey={hasKey}
            onSelectStage={pipeline.selectStage}
            onOpenBookScenario={onOpenBookScenario}
            onOpenNarrativeGraph={onOpenNarrativeGraph}
            onOpenIllustrations={onOpenIllustrations}
            onRunCustomAgent={onRunCustomAgent}
            onOpenFinale={onOpenFinale}
            onOpenFinaleAudit={onOpenFinaleAudit}
            onOpenGenSettings={onOpenGenSettings}
            onOpenStyleSelector={onOpenStyleSelector}
            assistantOnly={assistantOnly}
            soloAuthor
            aiHidden={!showAi}
            onRevealHelpers={() => setHelpersRevealed(true)}
            compareOpen={compareOpen}
            onToggleCompare={onToggleCompare}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="action-bar"
      className={cn(
        // Одна строка без переноса: зоны не наезжают друг на друга, середина
        // сжимается, лишнее обрезается. На телефоне отступы уже — 48px остаются
        // теми же, но чипсам нужна каждая пара пикселей.
        'flex min-w-0 shrink-0 items-center gap-2 overflow-hidden px-3 sm:px-4 phone:gap-1.5 phone:px-2',
        WORKSPACE_TOP_ROW,
        WORKSPACE_TOP_ROW_BORDER
      )}
    >
      {/* ── Левая зона: номер главы и статус сохранения ─────────────────── */}
      <div className="flex min-w-0 shrink-0 items-center gap-2">
        <ChapterIndicator chapter={activeChapter} />
        {assistantOnly && (
          <span
            data-testid="assist-mode-badge"
            title="ИИ советует и проверяет, текст главы пишет автор"
            className="hidden shrink-0 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-2xs font-semibold text-primary sm:inline-flex dark:border-primary/30 dark:bg-primary/15"
          >
            Я пишу сам
          </span>
        )}
      </div>

      {showEditorToolbar && activeChapter && (
        <>
          <Divider />
          <div
            className="min-w-0 flex-initial overflow-x-auto scrollbar-none"
            data-testid="action-bar-editor-tools"
          >
            <EditorTopToolbar {...toolbarProps} variant="bar" />
          </div>
        </>
      )}

      <Divider />

      {/* ── Запуск: непрерывная генерация и канал ───────────────────────────
          Сегмент `Пайплайн | API | Чат` виден на всех ширинах, включая телефон:
          это одно решение на сессию, и прятать его в лист «…» значило бы
          возвращать расхождение «что выбрал» и «что произойдёт». Непрерывная
          генерация на телефоне остаётся пунктом меню. */}
      <div className="flex shrink-0 items-center gap-1.5 phone:gap-1">
        <ContinuousRunButton
          onClick={onOpenGenSettings}
          finaleHint={finaleHint}
          disabledReason={assistantOnly ? ASSIST_NO_CONTINUOUS_HINT : null}
        />
        {/* Канал — рядом с запуском, а не у правой кромки: это выбор способа
            запуска, и при открытии правой панели он не должен уезжать. */}
        {!compactDuringRun && (
          <StageChannelSwitch
            value={pipeline.sessionChannel}
            onChange={pipeline.setChannel}
            apiDisabled={!hasKey}
            disabled={isBusy}
          />
        )}
      </div>

      {/* Гибкий распор: чипсы прижимаются к «…», а не растягиваются по строке.
          При нехватке места ряд обрезается (на телефоне — прокручивается).
          `phone:justify-start` важен: `justify-end` в flex-скроллере уводит
          начало ряда за отрицательный scrollLeft, и к первым чипсам нельзя
          вернуться. Край помечается затуханием, когда за ним есть содержимое. */}
      <div className="relative flex min-w-0 flex-1 items-center" data-testid="action-bar-steps-scroll">
        <div
          ref={stepsRef}
          data-testid="action-bar-steps-scroller"
          className="flex h-full min-w-0 flex-1 items-center justify-end overflow-hidden phone:justify-start phone:overflow-x-auto phone:scrollbar-none"
        >
          {compactDuringRun ? (
            // Телефон + прогон: середина пустая. Прогресс — только в полосе снизу
            // (`RunDock`), иначе одна и та же строка читается дважды.
            null
          ) : (
            <PipelineStepper
              status={pipeline.status}
              steps={pipeline.steps}
              stageModes={pipeline.modes}
              hasKey={hasKey}
              serviceStages={pipeline.serviceStages}
              currentIndex={pipeline.currentIndex}
              allDone={pipeline.allDone}
              doneCount={pipeline.doneCount}
              totalCount={pipeline.totalCount}
              onSelectStage={pipeline.selectStage}
              onRunCurrentStage={onRunCurrentStage}
              canRun={canRunCurrentStage}
              isBusy={isBusy}
              hasContent={hasContent}
              currentStage={pipeline.currentStage}
            />
          )}
        </div>
        {edges.start && (
          <span
            aria-hidden
            data-testid="action-bar-steps-edge-start"
            className="scroll-edge scroll-edge-start hidden phone:block"
          />
        )}
        {edges.end && (
          <span
            aria-hidden
            data-testid="action-bar-steps-edge-end"
            className="scroll-edge scroll-edge-end hidden phone:block"
          />
        )}
      </div>

      {/* ── Вторичное меню «…» и постоянный вызов чата ────────────────────── */}
      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={handleChat}
          aria-label={chatOpen ? 'Свернуть чат' : chatId ? 'Развернуть чат' : 'Открыть чат'}
          aria-pressed={chatOpen}
          title={chatOpen ? 'Свернуть чат' : chatId ? 'Развернуть чат' : 'Открыть чат'}
          data-testid="action-bar-chat"
          className="rounded-xl text-muted-foreground"
        >
          <EXTERNAL_CHAT className="h-4 w-4" />
        </Button>
        <ActionBarMenu
          chapterId={activeChapter?.id ?? null}
          hasPlan={hasPlan}
          hasContent={hasContent}
          isBusy={isBusy}
          // Этапы книги с id агентов: пункт подменю делает нужный этап текущим.
          stages={pipeline.steps}
          sessionChannel={pipeline.sessionChannel}
          hasKey={hasKey}
          onSelectStage={pipeline.selectStage}
          onOpenBookScenario={onOpenBookScenario}
          onOpenNarrativeGraph={onOpenNarrativeGraph}
          onOpenIllustrations={onOpenIllustrations}
          onRunCustomAgent={onRunCustomAgent}
          onOpenFinale={onOpenFinale}
          onOpenFinaleAudit={onOpenFinaleAudit}
          onOpenGenSettings={onOpenGenSettings}
          onOpenStyleSelector={onOpenStyleSelector}
          assistantOnly={assistantOnly}
          compareOpen={compareOpen}
          onToggleCompare={onToggleCompare}
        />
      </div>
    </div>
  );
};
