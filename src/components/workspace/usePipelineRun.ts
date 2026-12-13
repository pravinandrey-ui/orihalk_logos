import { useRef, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { useAgentStore } from '../../stores/useAgentStore';
import { resolvePromptSetId } from '../../data/workTypes';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { Book, Chapter, GenerationChannel } from '../../types/book';
import { PipelineStage } from '../../types/pipeline';
import { resolveRunStages, stageMode } from '../../utils/pipelineResolve';
import { isStageDone } from '../../utils/stageStatus';
import { askConfirm } from '../../utils/confirmAction';
import { launchStageChannel } from '../../utils/launchChannel';
import { showActionToast, showError, showInfo, showSuccess } from '../../utils/toast';
import { reportError } from '../../utils/errorReporter';
import { resolveApplyChapter } from '../../utils/applyTarget';
import { targetChapterMissingMessage } from '../../data/errorMessages';
import { useContinuousGeneration } from '../../hooks/useContinuousGeneration';
import { ExtractedEntityDiff } from '../../types/agent';
import { countDiffItems } from '../../types/revision';
import { consumeQuotaFallback } from '../../agents/runner';
import { AgentRunsApi } from './useAgentRuns';
import { ExternalStageApi } from './useExternalStageFlow';
import { WriterRunApi } from './useWriterRun';
import type { PipelineCurrentStage } from './workspaceTypes';
import { chapterDoneHint } from './pipelineStageLabel';
import { stageRerunConfirm } from './stageRerunConfirm';

/**
 * Прогон цепочки этапов: API-диспетчеризация, автопродолжение после внешнего
 * этапа и «остановить всё». Шаг двигается одним этапом за рендер (эффект
 * `continueIndex` в компоненте), чтобы каждый обработчик видел свежую книгу.
 */
export function usePipelineRun(args: {
  agents: AgentRunsApi;
  writer: WriterRunApi;
  external: ExternalStageApi;
  book: { currentBook: Book | null; activeChapter: Chapter | undefined };
  continuous: ReturnType<typeof useContinuousGeneration>;
}) {
  const { agents, writer, external, book, continuous } = args;

  const applyEntityDiff = useBookStore(state => state.applyEntityDiff);
  const undoLastEntityApply = useBookStore(state => state.undoLastEntityApply);

  const [continueIndex, setContinueIndex] = useState<number | null>(null);
  const continueStepRef = useRef<((index: number) => void) | null>(null);

  const runStages = external.runStages;

  /**
   * Выполняет API-этап цепочки существующим обработчиком. Обработчики агентов
   * сами ловят и «проглатывают» ошибку, поэтому об ошибке лимита узнаём через
   * общий сигнал транспорта (`consumeQuotaFallback`).
   * @returns нужно ли продолжать цепочку (этапы с диалогом-подтверждением её прерывают).
   */
  const runApiStage = async (stage: PipelineStage, index: number): Promise<boolean> => {
    const agent = useAgentStore.getState().getConfig(
      stage.agentId,
      resolvePromptSetId(book.currentBook)
    );
    let shouldContinue = false;

    if (!agent || !agent.builtIn) {
      await agents.handleRunCustomAgent(stage.agentId);
    } else {
      switch (stage.agentId) {
        case 'outliner':
          await agents.handleRunOutliner();
          shouldContinue = true;
          break;
        case 'writer':
          // Внутри API-ветки — без повторного выбора канала.
          await writer.runWriterViaApi();
          break;
        case 'editor':
          await agents.handleRunEditor();
          break;
        case 'entityExtractor':
          await agents.handleRunExtractor();
          break;
        case 'continuityChecker':
          await agents.handleRunContinuity();
          break;
        case 'betaReader':
          await agents.handleRunBetaReader();
          break;
        case 'critic':
          await agents.handleRunCritic();
          break;
        case 'reviser':
          agents.runReviserFromPalette();
          break;
        default:
          await agents.handleRunCustomAgent(stage.agentId);
          break;
      }
    }

    // «Умный» fallback: этап `auto` упал из-за лимита API — предлагаем бесплатный чат.
    if (stageMode(stage) === 'auto' && consumeQuotaFallback(stage.agentId)) {
      external.openExternalStage(stage, index);
      showActionToast('API вернул ошибку лимита. Можно выполнить бесплатно во внешнем чате.', {
        actionLabel: 'Открыть',
        onAction: () => external.openExternalStage(stage, index),
      });
    }

    return shouldContinue;
  };

  /** Один шаг автопродолжения: внешний этап открывает диалог, API-этап запускается как обычно. */
  continueStepRef.current = (index: number) => {
    const activeBook = useBookStore.getState().currentBook;
    const stages = resolveRunStages(activeBook);
    const stage = stages[index];
    if (!stage) {
      showInfo('Этап не найден — обновите список этапов.');
      return;
    }
    if (launchStageChannel(stage, activeBook) === 'external') {
      external.openExternalStage(stage, index);
      return;
    }
    void runApiStage(stage, index).then(shouldContinue => {
      if (shouldContinue) setContinueIndex(index + 1);
    });
  };

  /**
   * Ручной запуск этапа из строки действий. Диспетчеризация — по `agentId`, а не
   * по `kind`: клик по этапу «Непрерывность» запускает именно контролёра
   * непрерывности, а не Критика.
   *
   * `manual` — значение сегмента `Пайплайн | API | Чат`. Он действует только на
   * ручной запуск: непрерывный прогон и автопродолжение идут своим каналом
   * (`continueStepRef` ниже). Веток ровно две:
   *
   * 1. Явный выбор (`api`/`external`) решается **сразу** — без провенанса и без
   *    памяти выбора канала. Иначе этап, уже настроенный на внешний чат, уходил
   *    в `writer.handleRunWriter()`, а тот по памяти пары «книга+этап» молча
   *    запускал API: это и был второй наблюдаемый дефект старого сегмента.
   * 2. `pipeline`/не задано — прежняя ветка: проза идёт главным CTA (он помнит
   *    выбор канала и спрашивает его в диалоге), остальные этапы — по провенансу.
   */
  const launchStage = (stageId: string, manual?: GenerationChannel) => {
    const stageIndex = runStages.findIndex(s => s.id === stageId);
    const stage = stageIndex >= 0 ? runStages[stageIndex] : undefined;
    if (!stage) {
      showInfo('Этап не найден — обновите список этапов.');
      return;
    }

    const activeBook = useBookStore.getState().currentBook;

    // 1. Явный выбор сессии сильнее и провенанса, и памяти выбора канала.
    if (manual === 'api' || manual === 'external') {
      if (manual === 'external') return external.openExternalStage(stage, stageIndex);
      if (stage.kind === 'prose' && stage.agentId === 'writer') {
        return void writer.runWriterViaApi();
      }
      return void runApiStage(stage, stageIndex);
    }

    // 2. «Пайплайн»: проза — главный CTA (провенанс + память выбора канала).
    if (stage.kind === 'prose' && stage.agentId === 'writer') {
      return writer.handleRunWriter();
    }

    // 3. Этап во внешнем чате выполняем вручную — без вызова API.
    if (launchStageChannel(stage, activeBook) === 'external') {
      return external.openExternalStage(stage, stageIndex);
    }

    // 4. API: внутри `runApiStage` диспетчер по `agentId`; для `auto` он же
    // откроет внешний чат, если провайдер ответил ошибкой лимита.
    return void runApiStage(stage, stageIndex);
  };

  /**
   * Ручной запуск с проверкой «а этап уже выполнен?».
   *
   * Правило живёт в `stageRerunConfirm` (чистая функция): выполненный этап почти
   * всегда что-то перезаписывает — план, дифф Библии, текст, — поэтому молча он
   * не перезапускается. `skipConfirm` — для прогона, автопродолжения и ответа
   * «Да, обновить Библию»: там решение уже принято выше по потоку.
   */
  const handleRunStage = async (
    stageId: string,
    manual?: GenerationChannel,
    opts?: { skipConfirm?: boolean }
  ): Promise<void> => {
    const stage = runStages.find(entry => entry.id === stageId);
    if (!stage) {
      showInfo('Этап не найден — обновите список этапов.');
      return;
    }

    if (!opts?.skipConfirm) {
      const decision = stageRerunConfirm(stage, {
        done: isStageDone(stage, book.currentBook, book.activeChapter),
      });
      if (decision === 'info') {
        // Анализ текст главы не правит: диалог был бы шумом, но сказать об
        // повторном прогоне всё равно нужно.
        showInfo(`«${stage.label}» выполнится заново: текст главы не меняется`);
      } else if (decision && !(await askConfirm(decision))) {
        return;
      }
    }

    launchStage(stageId, manual);
  };

  /**
   * Запуск «текущего» этапа — единственный вход главной кнопки и
   * `Cmd/Ctrl+Enter`. Текущего может не быть: все выполняемые этапы закрыты,
   * и тогда строка вместо кнопки показывает «Глава завершена», а хоткей
   * объясняет, почему ничего не запустилось.
   */
  const runCurrentStage = (
    currentStage: PipelineCurrentStage | null,
    manual?: GenerationChannel
  ): void => {
    if (!currentStage) {
      showInfo(chapterDoneHint());
      return;
    }
    void handleRunStage(currentStage.id, manual);
  };

  /**
   * Применяет прошедшие отбор изменения мира к **главе результата**. Сразу
   * после записи предлагает один шаг отмены.
   *
   * Глава приходит явно (резолвится `resolveApplyChapter`): диалог модальный, но
   * дерево глав — нет, и автор мог открыть другую главу, пока Хранитель работал.
   * Фолбэка «активная глава» здесь нет: дифф в чужой текст — тихая потеря.
   *
   * Пустой дифф — валидный успешный ответ Хранителя мира: «Применить» закрывает
   * главу провенансом Библии, а тост говорит об этом прямо.
   */
  const applyWorldDiff = (filteredDiff: ExtractedEntityDiff, chapterId?: string | null) => {
    const chapter = resolveApplyChapter(useBookStore.getState().currentBook, chapterId);
    if (!chapter) {
      reportError(
        new Error(`Глава ${chapterId ?? '—'} для применения мира не найдена`),
        'world:apply'
      );
      showError(targetChapterMissingMessage('Хранитель мира'));
      return;
    }
    const isEmpty = countDiffItems(filteredDiff) === 0;
    applyEntityDiff(chapter.id, filteredDiff);
    showActionToast(isEmpty ? 'Глава учтена в Библии: изменений нет' : 'Изменения мира применены', {
      actionLabel: 'Отменить',
      onAction: () => {
        if (undoLastEntityApply()) showSuccess('Изменения мира отменены');
      },
    });
  };

  /**
   * «Применить и продолжить пайплайн»: дифф мира уже применён, поэтому просто
   * передаём эстафету автопродолжению.
   */
  const handleApplyWorldDiffAndContinue = (
    filteredDiff: ExtractedEntityDiff,
    chapterId?: string | null
  ) => {
    // Пайплайн уже идёт дальше — отмену не предлагаем: следующий этап читает
    // применённую Библию, и «Отменить» посреди прогона дало бы рассогласование.
    const chapter = resolveApplyChapter(useBookStore.getState().currentBook, chapterId);
    if (!chapter) {
      reportError(
        new Error(`Глава ${chapterId ?? '—'} для продолжения пайплайна не найдена`),
        'world:apply'
      );
      showError(targetChapterMissingMessage('Хранитель мира'));
      return;
    }
    applyEntityDiff(chapter.id, filteredDiff);
    const worldIndex = runStages.findIndex(stage => stage.kind === 'world');
    if (worldIndex >= 0) setContinueIndex(worldIndex + 1);
  };

  /**
   * Единая остановка для панели действий: гасит непрерывный прогон, если он идёт,
   * иначе прерывает активный одиночный запрос агента.
   */
  const handleStopActiveWork = () => {
    if (continuous.isRunning) {
      continuous.stop();
      return;
    }
    useApiStatsStore.getState().abortActiveRequest();
  };

  return {
    continueIndex,
    setContinueIndex,
    continueStepRef,
    runApiStage,
    handleRunStage,
    runCurrentStage,
    applyWorldDiff,
    handleApplyWorldDiffAndContinue,
    handleStopActiveWork,
  };
}

export type PipelineRunApi = ReturnType<typeof usePipelineRun>;
