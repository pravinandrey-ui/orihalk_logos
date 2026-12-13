import { create } from 'zustand';
import { generateId } from '../utils/ids';
import type {
  BackgroundTask,
  BackgroundTaskKind,
  BackgroundTaskProgress,
} from '../utils/backgroundTasks';

/**
 * Реестр фоновых задач сессии.
 *
 * Задача — не прогон и не пайплайн: это «что я запустил и что из этого вышло»,
 * когда окно уже закрыто. Поэтому задачи живут **в памяти** (перезагрузка их не
 * воскрешает — незавершённый разбор импорта восстанавливается черновиком), и
 * каждая несёт `bookId`: результат применяется к своей книге даже после
 * переключения.
 *
 * Завершённые задачи остаются в реестре, чтобы «Открыть» из тоста и повторное
 * открытие модалки видели прошлый результат; `clearFinished` убирает их, когда
 * автор закрывает меню.
 */
interface StartBackgroundTaskInput {
  kind: BackgroundTaskKind;
  title: string;
  bookId: string | null;
  /** Свой id, если вызывающий уже показал прогресс (разбор импорта). */
  id?: string;
  progress?: BackgroundTaskProgress | null;
}

interface BackgroundTasksState {
  tasks: BackgroundTask[];
  /** Начать задачу: возвращает id, им же адресуются прогресс и завершение. */
  start: (input: StartBackgroundTaskInput) => string;
  progress: (id: string, progress: BackgroundTaskProgress) => void;
  finish: (id: string, result?: { summary?: string; payload?: unknown }) => void;
  fail: (id: string, error?: string) => void;
  setPayload: (id: string, payload: unknown) => void;
  remove: (id: string) => void;
  clearFinished: () => void;
}

const MAX_TASKS = 20;

export const useBackgroundTasksStore = create<BackgroundTasksState>(set => ({
  tasks: [],

  start: input => {
    const id = input.id ?? generateId();
    set(state => {
      const existing = state.tasks.find(task => task.id === id);
      if (existing) return state;
      const task: BackgroundTask = {
        id,
        kind: input.kind,
        title: input.title,
        bookId: input.bookId,
        status: 'running',
        progress: input.progress ?? null,
        summary: null,
        error: null,
        payload: null,
        createdAt: Date.now(),
        finishedAt: null,
      };
      // Свежие сверху; хвост режется, чтобы реестр не рос бесконечно за сессию.
      return { tasks: [task, ...state.tasks].slice(0, MAX_TASKS) };
    });
    return id;
  },

  progress: (id, progress) =>
    set(state => ({
      tasks: state.tasks.map(task =>
        task.id === id && task.status === 'running' ? { ...task, progress } : task
      ),
    })),

  finish: (id, result) =>
    set(state => ({
      tasks: state.tasks.map(task =>
        task.id === id
          ? {
              ...task,
              status: 'done',
              summary: result?.summary ?? task.summary,
              payload: result?.payload !== undefined ? result.payload : task.payload,
              finishedAt: Date.now(),
            }
          : task
      ),
    })),

  fail: (id, error) =>
    set(state => ({
      tasks: state.tasks.map(task =>
        task.id === id
          ? {
              ...task,
              status: 'failed',
              error: error ?? 'Операция не завершилась',
              finishedAt: Date.now(),
            }
          : task
      ),
    })),

  setPayload: (id, payload) =>
    set(state => ({
      tasks: state.tasks.map(task => (task.id === id ? { ...task, payload } : task)),
    })),

  remove: id => set(state => ({ tasks: state.tasks.filter(task => task.id !== id) })),

  clearFinished: () =>
    set(state => {
      const tasks = state.tasks.filter(task => task.status === 'running');
      return tasks.length === state.tasks.length ? state : { tasks };
    }),
}));

/** Идущие задачи — для индикатора в шапке. */
export function runningTasks(tasks: BackgroundTask[]): BackgroundTask[] {
  return tasks.filter(task => task.status === 'running');
}

/**
 * Последняя задача данного вида для книги: по ней модалка восстанавливает
 * реальное состояние («Уже идёт: 4 из 12» / прошлый результат).
 */
export function latestTaskOf(
  tasks: BackgroundTask[],
  kind: BackgroundTaskKind,
  bookId: string | null
): BackgroundTask | null {
  return tasks.find(task => task.kind === kind && task.bookId === bookId) ?? null;
}
