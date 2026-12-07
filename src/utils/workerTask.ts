/**
 * Типизированный клиент задачи в Web Worker.
 *
 * Тяжёлые вычисления (diff больших текстов, Zod-разбор ответа модели) уходят с
 * главного потока, но приложение обязано оставаться работоспособным и там, где
 * воркера нет (jsdom в юнит-тестах, старые браузеры, сбой инициализации). Поэтому
 * у каждой задачи есть **синхронный фолбэк** — та же чистая функция, что
 * исполняет воркер (один источник истины).
 *
 * Правила:
 *  - воркер создаётся лениво при первом `run`;
 *  - после `onerror`/`messageerror` он помечается битым, и все следующие вызовы
 *    идут в фолбэк (оживлять бесконечно не пытаемся);
 *  - очередь ограничивает число одновременных запросов (`concurrency`, по
 *    умолчанию 1 — diff не должен штормить);
 *  - отмена (`AbortSignal`) завершает воркер: отменить одну задачу внутри него
 *    нельзя, а ждать её результата незачем;
 *  - `dispose()` идемпотентен и отклоняет все незавершённые задачи — включая те,
 *    что уже считаются фолбэком: иначе их промисы висели бы вечно.
 *
 * Конверт сообщения один на всех: воркер получает `{ id, req }` и отвечает
 * `{ id, result }` либо `{ id, error }`. Запрос обязан лежать в `req` — воркер,
 * читающий поля из корня конверта, получает `undefined` и (как diff) молча
 * отвечает «изменений нет».
 */
import { reportError } from './errorReporter';

export interface WorkerTaskRunOptions {
  signal?: AbortSignal;
}

interface WorkerTask<Req, Res> {
  readonly id: string;
  run(req: Req, opts?: WorkerTaskRunOptions): Promise<Res>;
  dispose(): void;
}

interface WorkerTaskSpec<Req, Res> {
  /** Идентификатор для диагностики и scope в `reportError`. */
  id: string;
  create: () => Worker;
  /** Синхронный/асинхронный путь: jsdom, нет Worker, сбой воркера. */
  fallback: (req: Req) => Res | Promise<Res>;
  /** Потолок ожидания ответа воркера; `0` — без таймаута. */
  timeoutMs?: number;
  /** Сколько запросов держать в воркере одновременно. */
  concurrency?: number;
}

interface Job<Req, Res> {
  id: number;
  req: Req;
  resolve: (value: Res) => void;
  reject: (error: unknown) => void;
  settled: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  detachAbort: (() => void) | null;
}

interface WorkerReply<Res> {
  id: number;
  result?: Res;
  error?: string;
}

const DEFAULT_WORKER_TIMEOUT_MS = 20_000;

function abortError(): Error {
  const error = new Error('Расчёт отменён');
  error.name = 'AbortError';
  return error;
}

export function createWorkerTask<Req, Res>(spec: WorkerTaskSpec<Req, Res>): WorkerTask<Req, Res> {
  const timeoutMs = spec.timeoutMs ?? DEFAULT_WORKER_TIMEOUT_MS;
  const limit = Math.max(1, spec.concurrency ?? 1);

  let worker: Worker | null = null;
  let broken = false;
  let disposed = false;
  let activeCount = 0;
  let sequence = 0;

  const active = new Map<number, Job<Req, Res>>();
  const queue: Job<Req, Res>[] = [];
  /**
   * Все незавершённые задачи — включая те, что считаются фолбэком.
   *
   * Воркер и очередь задачу не держат, как только она ушла на главный поток,
   * поэтому `dispose()` по ним не видел ожидающего промиса с фолбэком: он висел
   * вечно, а размонтированный компонент не получал отказа. Набор — единственное
   * место, где задача живёт от создания до `settle`.
   */
  const inflight = new Set<Job<Req, Res>>();

  function cleanup(job: Job<Req, Res>): void {
    if (job.timer !== null) {
      clearTimeout(job.timer);
      job.timer = null;
    }
    if (job.detachAbort) {
      job.detachAbort();
      job.detachAbort = null;
    }
  }

  function settle(
    job: Job<Req, Res>,
    outcome: { ok: true; value: Res } | { ok: false; error: unknown }
  ): void {
    if (job.settled) return;
    job.settled = true;
    inflight.delete(job);
    cleanup(job);
    if (outcome.ok) job.resolve(outcome.value);
    else job.reject(outcome.error);
  }

  function dropWorker(): void {
    if (!worker) return;
    try {
      worker.terminate();
    } catch {
      /* воркер уже мёртв */
    }
    worker = null;
  }

  function runFallback(job: Job<Req, Res>): void {
    if (job.settled) return;
    let result: Res | Promise<Res>;
    try {
      result = spec.fallback(job.req);
    } catch (error) {
      settle(job, { ok: false, error });
      return;
    }
    void Promise.resolve(result).then(
      value => settle(job, { ok: true, value }),
      error => settle(job, { ok: false, error })
    );
  }

  function handleMessage(data: WorkerReply<Res>): void {
    if (!data || typeof data.id !== 'number') return;
    const job = active.get(data.id);
    if (!job) return;
    active.delete(data.id);
    activeCount = Math.max(0, activeCount - 1);
    if (typeof data.error === 'string') {
      // Воркер жив, но задача упала: считаем на главном потоке тем же кодом.
      runFallback(job);
    } else {
      settle(job, { ok: true, value: data.result as Res });
    }
    pump();
  }

  function handleWorkerFailure(reason: unknown): void {
    if (broken) return;
    broken = true;
    dropWorker();
    const failed = [...active.values()];
    active.clear();
    activeCount = 0;
    // Деградация ожидаемая: работа продолжается на главном потоке — без тоста.
    reportError(reason, `worker:${spec.id}`, { silent: true, quiet: true });
    for (const job of failed) runFallback(job);
    pump();
  }

  function start(job: Job<Req, Res>): void {
    activeCount += 1;

    if (!worker && !broken) {
      if (typeof Worker === 'undefined') {
        broken = true;
      } else {
        try {
          worker = spec.create();
          worker.onmessage = (event: MessageEvent<WorkerReply<Res>>) => handleMessage(event.data);
          worker.onerror = event =>
            handleWorkerFailure(event instanceof Error ? event : new Error('Ошибка воркера'));
          worker.onmessageerror = () =>
            handleWorkerFailure(new Error('Не удалось прочитать ответ воркера'));
        } catch (error) {
          broken = true;
          worker = null;
          reportError(error, `worker:${spec.id}`, { silent: true, quiet: true });
        }
      }
    }

    if (!worker) {
      activeCount = Math.max(0, activeCount - 1);
      runFallback(job);
      return;
    }

    const current = worker;
    active.set(job.id, job);
    if (timeoutMs > 0) {
      job.timer = setTimeout(() => {
        if (job.settled) return;
        active.delete(job.id);
        // Воркер завис — пересоздадим его, а результат посчитаем на потоке.
        handleWorkerFailure(new Error(`Задача «${spec.id}» не ответила за ${timeoutMs} мс`));
        activeCount = Math.max(0, activeCount - 1);
        runFallback(job);
        pump();
      }, timeoutMs);
    }
    try {
      current.postMessage({ id: job.id, req: job.req });
    } catch (error) {
      active.delete(job.id);
      activeCount = Math.max(0, activeCount - 1);
      handleWorkerFailure(error);
      runFallback(job);
    }
  }

  function pump(): void {
    if (disposed) return;
    while (activeCount < limit && queue.length > 0) {
      const job = queue.shift();
      if (!job || job.settled) continue;
      start(job);
    }
  }

  function run(req: Req, opts?: WorkerTaskRunOptions): Promise<Res> {
    if (disposed) return Promise.reject(new Error(`Задача «${spec.id}» освобождена`));
    const signal = opts?.signal;
    if (signal?.aborted) return Promise.reject(abortError());

    sequence += 1;
    return new Promise<Res>((resolve, reject) => {
      const job: Job<Req, Res> = {
        id: sequence,
        req,
        resolve,
        reject,
        settled: false,
        timer: null,
        detachAbort: null,
      };

      if (signal) {
        const onAbort = () => {
          const index = queue.indexOf(job);
          if (index >= 0) queue.splice(index, 1);
          if (active.get(job.id) === job) {
            active.delete(job.id);
            activeCount = Math.max(0, activeCount - 1);
            // Отменить одну задачу внутри воркера нельзя — пересоздаём его.
            dropWorker();
            pump();
          }
          settle(job, { ok: false, error: abortError() });
        };
        signal.addEventListener('abort', onAbort, { once: true });
        job.detachAbort = () => signal.removeEventListener('abort', onAbort);
      }

      inflight.add(job);
      queue.push(job);
      pump();
    });
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    dropWorker();
    // Берём `inflight`, а не `active + queue`: задача, уже ушедшая в фолбэк,
    // там не лежит, но её промис тоже обязан завершиться отказом.
    const pending = [...inflight];
    active.clear();
    queue.length = 0;
    activeCount = 0;
    for (const job of pending)
      settle(job, { ok: false, error: new Error(`Задача «${spec.id}» освобождена`) });
  }

  return { id: spec.id, run, dispose };
}
