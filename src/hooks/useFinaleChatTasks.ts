import { useCallback, useEffect, useState } from 'react';
import {
  buildFinaleAuditChatTask,
  buildFinalizerChatTask,
  type MetaChatTask,
} from '../agents/runner';
import type { Book } from '../types/book';
import type { SeriesContext } from '../types/series';
import type { FinaleAuditResult, FinaleMode, FinalePlanResult } from '../types/finale';
import { useBookStore } from '../stores/useBookStore';

interface FinaleChatTasksArgs {
  /** Диалог открыт: при каждом открытии задачи сбрасываются. */
  open: boolean;
  /** Книга сменилась — старые задачи к новой книге не относятся. */
  bookId: string | undefined;
  mode: FinaleMode;
  maxOpenThreads: number;
  autoFinalize: boolean;
  /** Ответ чата на шаге плана: диалог сам решает про шаг и состояние. */
  onPlanApplied: (result: FinalePlanResult) => void;
  /** Ответ чата на шаге аудита: отчёт показывает диалог. */
  onAuditApplied: (result: FinaleAuditResult) => void;
}

interface FinaleChatTasks {
  planChatTask: MetaChatTask<FinalePlanResult> | null;
  auditChatTask: MetaChatTask<FinaleAuditResult> | null;
  /** Внешний канал: собрать задание плана и открыть чат-шаг. */
  openPlanTask: (book: Book, series?: SeriesContext | null) => void;
  /** Внешний канал: собрать задание аудита и открыть чат-шаг. */
  openAuditTask: (book: Book, series?: SeriesContext | null) => void;
  applyPlan: (result: FinalePlanResult) => void;
  applyAudit: (result: FinaleAuditResult) => void;
  closePlanTask: () => void;
  closeAuditTask: () => void;
}

/**
 * Чат-задачи финала — это I/O канала, а не логика шагов диалога.
 *
 * Задание собирают билдеры `metaChatTasks` (тот же текст, что уходит в API),
 * ответ применяет парсер самой задачи (`MetaChatDialog`). Здесь живёт только
 * состояние «какая задача открыта» и запись результата: шаги диалога и его
 * кнопки остаются у `FinaleDialog`, который передаёт переходы колбэками.
 */
export function useFinaleChatTasks({
  open,
  bookId,
  mode,
  maxOpenThreads,
  autoFinalize,
  onPlanApplied,
  onAuditApplied,
}: FinaleChatTasksArgs): FinaleChatTasks {
  const [planChatTask, setPlanChatTask] = useState<MetaChatTask<FinalePlanResult> | null>(null);
  const [auditChatTask, setAuditChatTask] = useState<MetaChatTask<FinaleAuditResult> | null>(null);

  // Сброс на каждом открытии: чат-шаг не должен «доехать» до следующего захода.
  useEffect(() => {
    setPlanChatTask(null);
    setAuditChatTask(null);
  }, [open, bookId]);

  const openPlanTask = useCallback(
    (book: Book, series?: SeriesContext | null) =>
      setPlanChatTask(buildFinalizerChatTask(book, mode, maxOpenThreads, series)),
    [mode, maxOpenThreads]
  );

  const openAuditTask = useCallback(
    (book: Book, series?: SeriesContext | null) =>
      setAuditChatTask(buildFinaleAuditChatTask(book, mode, maxOpenThreads, series)),
    [mode, maxOpenThreads]
  );

  /**
   * План из чата — предложение, как и ответ API: в книгу он попадает только
   * кнопкой «Применить план», поэтому здесь сохраняется лишь `lastPlan`.
   */
  const applyPlan = useCallback(
    (result: FinalePlanResult) => {
      useBookStore.getState().updateFinaleConfig({
        mode,
        maxOpenThreads,
        autoFinalize,
        lastPlan: result,
      });
      onPlanApplied(result);
    },
    [mode, maxOpenThreads, autoFinalize, onPlanApplied]
  );

  const applyAudit = useCallback(
    (result: FinaleAuditResult) => {
      onAuditApplied(result);
    },
    [onAuditApplied]
  );

  const closePlanTask = useCallback(() => setPlanChatTask(null), []);
  const closeAuditTask = useCallback(() => setAuditChatTask(null), []);

  return {
    planChatTask,
    auditChatTask,
    openPlanTask,
    openAuditTask,
    applyPlan,
    applyAudit,
    closePlanTask,
    closeAuditTask,
  };
}
