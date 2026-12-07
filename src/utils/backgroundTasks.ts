/**
 * Фоновые операции: типы, подписи и «Открыть» для реестра задач сессии.
 *
 * Долгие операции (сжатие описаний, адаптер промптов, разбор импорта) не должны
 * держать модалку: автор закрывает окно, работа продолжается, результат не
 * теряется. Состояние такой операции живёт в
 * `stores/useBackgroundTasksStore.ts` — **в памяти**, не в книге и не на диске:
 * это состояние устройства и сессии, как открытые панели. Перезагрузка его не
 * воскрешает; незавершённый разбор импорта восстанавливается не задачей, а
 * черновиком (`utils/bookImport/draft.ts`).
 *
 * Здесь только то, что нужно всем потребителям: форма задачи, подпись прогресса,
 * карта «куда ведёт Открыть» и флаги остановки.
 */
import { emitAppCommand } from './commandBus';

/** Что за операция: определяет адрес «Открыть» и текст тоста. */
export type BackgroundTaskKind = 'bible-compaction' | 'prompt-adapter' | 'book-import';

type BackgroundTaskStatus = 'running' | 'done' | 'failed';

export interface BackgroundTaskProgress {
  done: number;
  total: number;
  /** Что именно считается: «описания», «наборы», «правки». */
  label?: string;
}

export interface BackgroundTask {
  id: string;
  kind: BackgroundTaskKind;
  /** Название для индикатора и меню: «Сжатие описаний», «Импорт книги». */
  title: string;
  /**
   * Книга, к которой относится задача. Нужна, чтобы результат применялся к
   * своей книге, даже если автор успел переключиться на другую.
   */
  bookId: string | null;
  status: BackgroundTaskStatus;
  progress: BackgroundTaskProgress | null;
  /** Итог одной строкой: «сжато 7 из 12», «книга записана». */
  summary: string | null;
  error: string | null;
  /** Результат операции, который надо применить (адаптер, разбор). */
  payload: unknown;
  createdAt: number;
  finishedAt: number | null;
}

/** «4 из 12» — одна форма подписи прогресса на всё приложение. */
export function progressLabel(progress: BackgroundTaskProgress | null): string {
  if (!progress) return 'в работе';
  return progress.label
    ? `${progress.done} из ${progress.total} ${progress.label}`
    : `${progress.done} из ${progress.total}`;
}

/**
 * «Открыть» ведёт туда, где виден результат: сжатие — в Библию (там описания),
 * адаптер — в «Детали → Агенты», импорт — в мастер импорта. Один адрес на задачу,
 * чтобы индикатор и тост не расходились.
 */
export function openBackgroundTask(task: Pick<BackgroundTask, 'kind'>): void {
  if (task.kind === 'bible-compaction') {
    emitAppCommand({ type: 'open-bible' });
    return;
  }
  if (task.kind === 'prompt-adapter') {
    emitAppCommand({ type: 'open-agent-tab', tab: 'agents' });
    return;
  }
  emitAppCommand({ type: 'open-book-import' });
}

/**
 * Флаги остановки — вне стора: их читает сам прогон (`shouldStop`), а не React.
 * Ключ — id задачи, поэтому повторный запуск той же операции не наследует
 * прошлую остановку.
 */
const stopRequests = new Set<string>();

export function requestTaskStop(id: string): void {
  stopRequests.add(id);
}

export function isTaskStopRequested(id: string): boolean {
  return stopRequests.has(id);
}

export function clearTaskStop(id: string): void {
  stopRequests.delete(id);
}
