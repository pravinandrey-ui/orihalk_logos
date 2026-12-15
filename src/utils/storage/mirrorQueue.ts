/**
 * Очередь зеркала рукописи.
 *
 * Зеркало пишет **весь** документ книги, поэтому запись на каждое нажатие была
 * бы дорогой. Правило простое: правки складываются в очередь, запись идёт через
 * `MIRROR_THROTTLE_MS` после последней правки, плюс принудительно на
 * `pagehide`/уходе в фон. Дублирование по книге схлопывается: одна книга —
 * одна отложенная запись.
 *
 * Модуль не знает ни о сторах, ни о DOM: ввод-вывод приходит через
 * `configureMirrorQueue`, поэтому очередь тестируется фейковым драйвером.
 * Ошибки — только через `reportError` (`storage:mirror`) и состояние для плашки.
 */
import { reportError } from '../errorReporter';
import type { MirrorSnapshot } from './mirrorTypes';
import type { MirrorFiles } from './mirrorWriter';

/** Пауза после последней правки: 5 с — компромисс между свежестью и ценой. */
export const MIRROR_THROTTLE_MS = 5_000;

/** Ввод-вывод очереди: собирается в `hooks/useAutoMirror.ts`. */
export interface MirrorQueueIo {
  /** Доступно ли зеркало в браузере (OPFS). */
  supported(): boolean;
  /** Включил ли автор зеркалирование (`mirrorEnabled`). */
  enabled(): boolean;
  /** Документ книги для записи; `null` — книги уже нет. */
  read(bookId: string): MirrorFiles | null;
  /**
   * Записать во все доступные места.
   *
   * `folder: null` — папка автора не выбрана, писать туда было некуда; `false` —
   * папка есть, но файл в неё не лёг. Разница видна в плашке, поэтому она
   * возвращается наружу, а не тонет в одной булевой «получилось».
   */
  write(files: MirrorFiles): Promise<{
    opfs: boolean;
    folder: boolean | null;
    /** В папке автора найдена более свежая версия — файл не тронут. */
    folderConflict?: boolean;
  }>;
  now?(): number;
  throttleMs?: number;
}

interface PendingEntry {
  reason: string;
  timer: ReturnType<typeof setTimeout> | null;
}

const EMPTY_SNAPSHOT: MirrorSnapshot = {
  state: 'idle',
  lastSyncedAt: null,
  error: null,
  lastReason: null,
  folderWritten: null,
  folderConflict: false,
};

let io: MirrorQueueIo | null = null;
const pending = new Map<string, PendingEntry>();
const listeners = new Set<(snapshot: MirrorSnapshot) => void>();
let snapshot: MirrorSnapshot = { ...EMPTY_SNAPSHOT };
/** Хвост цепочки записей: две книги пишутся строго по очереди. */
let writing: Promise<void> = Promise.resolve();
let lifecycleInstalled = false;

function notify(): void {
  for (const listener of [...listeners]) listener(snapshot);
}

function setSnapshot(patch: Partial<MirrorSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  notify();
}

/** Текущее состояние зеркала (для плашки «Сохранение и копии»). */
export function getMirrorSnapshot(): MirrorSnapshot {
  return snapshot;
}

/** Подписка на состояние зеркала. */
export function subscribeMirrorState(listener: (snapshot: MirrorSnapshot) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function clearPending(): void {
  for (const entry of pending.values()) {
    if (entry.timer) clearTimeout(entry.timer);
  }
  pending.clear();
}

/**
 * Подключить ввод-вывод (в тестах — фейковый). Вызов с `null` сбрасывает
 * очередь: между тестами и при выходе из рабочей зоны.
 */
export function configureMirrorQueue(next: MirrorQueueIo | null): void {
  clearPending();
  io = next;
  if (!next) {
    snapshot = { ...EMPTY_SNAPSHOT };
    notify();
    return;
  }
  if (!next.supported())
    setSnapshot({ state: 'unsupported', error: null, folderWritten: null, folderConflict: false });
  else if (!next.enabled())
    setSnapshot({ state: 'off', error: null, folderWritten: null, folderConflict: false });
  else setSnapshot({ state: 'idle', error: null, folderWritten: null, folderConflict: false });
}

async function writeBook(bookId: string, reason: string): Promise<void> {
  const current = io;
  if (!current) return;
  if (!current.supported()) {
    setSnapshot({ state: 'unsupported' });
    return;
  }
  if (!current.enabled()) {
    setSnapshot({ state: 'off' });
    return;
  }

  const files = current.read(bookId);
  // Книгу удалили, пока запись стояла в очереди, — писать нечего и некому.
  if (!files) return;

  setSnapshot({ state: 'writing', lastReason: reason });
  try {
    const result = await current.write(files);
    if (!result.opfs && result.folder !== true) {
      throw new Error('зеркало: ни OPFS, ни папка не приняли файл');
    }
    setSnapshot({
      state: 'idle',
      lastSyncedAt: current.now?.() ?? Date.now(),
      error: null,
      lastReason: reason,
      // `false` — папка была, но файл не лёг: плашка скажет это отдельно от OPFS.
      folderWritten: result.folder,
      folderConflict: result.folderConflict ?? false,
    });
  } catch (error) {
    const appError = reportError(error, 'storage:mirror', { silent: true });
    setSnapshot({
      state: 'error',
      error: appError.userMessage,
      lastReason: reason,
      folderWritten: null,
      folderConflict: false,
    });
  }
}

function enqueueWrite(bookId: string, reason: string): Promise<void> {
  writing = writing.then(
    () => writeBook(bookId, reason),
    () => writeBook(bookId, reason)
  );
  return writing;
}

/**
 * Попросить зеркало записать книгу. Повторные вызовы в пределах окна throttle
 * схлопываются в одну запись — независимо от того, что именно изменилось.
 */
export function requestMirror(bookId: string, reason = 'edit'): void {
  const current = io;
  if (!current) return;
  if (!current.supported()) {
    setSnapshot({ state: 'unsupported' });
    return;
  }
  if (!current.enabled()) {
    setSnapshot({ state: 'off' });
    return;
  }

  const existing = pending.get(bookId);
  if (existing?.timer) clearTimeout(existing.timer);
  const delay = current.throttleMs ?? MIRROR_THROTTLE_MS;
  const timer = setTimeout(() => {
    pending.delete(bookId);
    void enqueueWrite(bookId, reason);
  }, delay);
  pending.set(bookId, { reason, timer });
}

/** Записать всё отложенное немедленно: `pagehide`, уход в фон, конец прогона. */
export async function flushMirror(reason = 'flush'): Promise<void> {
  const jobs = [...pending.entries()].map(([bookId, entry]) => {
    if (entry.timer) clearTimeout(entry.timer);
    return { bookId, reason: entry.reason === 'edit' ? reason : entry.reason };
  });
  pending.clear();
  for (const job of jobs) void enqueueWrite(job.bookId, job.reason);
  await writing;
}

/**
 * Жизненный цикл страницы: `pagehide` (закрытие вкладки/навигация) и уход в фон
 * (мобильные браузеры замораживают страницу без `pagehide`).
 */
export function installMirrorLifecycle(): void {
  if (lifecycleInstalled || typeof window === 'undefined' || !window.addEventListener) return;
  lifecycleInstalled = true;
  const flush = () => {
    void flushMirror('pagehide');
  };
  window.addEventListener('pagehide', flush);
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
  }
}

/** Сброс между тестами и сессиями: очередь, состояние и обработчики жизни. */
export function resetMirrorQueue(): void {
  configureMirrorQueue(null);
  writing = Promise.resolve();
}
