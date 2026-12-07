import { describe, it, expect, vi, afterEach } from 'vitest';
import { createWorkerTask } from '../workerTask';

/** Мини-воркер: умеет ответить, промолчать или упасть — без реального потока. */
class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onmessageerror: ((event: unknown) => void) | null = null;
  terminated = false;
  posted: unknown[] = [];

  constructor(
    private readonly behaviour: 'reply' | 'silent' | 'error' = 'reply',
    private readonly replyValue: unknown = 'ok'
  ) {
    FakeWorker.instances.push(this);
  }

  postMessage(message: { id: number }): void {
    this.posted.push(message);
    if (this.behaviour === 'reply') {
      queueMicrotask(() => this.onmessage?.({ data: { id: message.id, result: this.replyValue } }));
    } else if (this.behaviour === 'error') {
      queueMicrotask(() => this.onerror?.(new Error('воркер упал')));
    }
  }

  terminate(): void {
    this.terminated = true;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeWorker.instances = [];
});

describe('createWorkerTask', () => {
  it('считает в воркере, когда он доступен', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const fallback = vi.fn(() => 'fallback');
    const task = createWorkerTask<string, string>({
      id: 'test',
      create: () => new FakeWorker('reply', 'worker') as unknown as Worker,
      fallback,
    });

    await expect(task.run('x')).resolves.toBe('worker');
    expect(fallback).not.toHaveBeenCalled();
    // Конверт сообщения: `{ id, req }` — воркеры читают запрос только из `req`.
    expect(FakeWorker.instances[0].posted).toEqual([{ id: 1, req: 'x' }]);
    task.dispose();
  });

  it('уходит в фолбэк, когда Worker недоступен (jsdom/node)', async () => {
    vi.stubGlobal('Worker', undefined);
    const task = createWorkerTask<number, number>({
      id: 'test',
      create: () => {
        throw new Error('не должен вызываться');
      },
      fallback: value => value * 2,
    });

    await expect(task.run(21)).resolves.toBe(42);
    task.dispose();
  });

  it('после падения воркера все вызовы идут в фолбэк', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const fallback = vi.fn((value: string) => `fallback:${value}`);
    const task = createWorkerTask<string, string>({
      id: 'test',
      concurrency: 1,
      create: () => new FakeWorker('error') as unknown as Worker,
      fallback,
    });

    await expect(task.run('a')).resolves.toBe('fallback:a');
    await expect(task.run('b')).resolves.toBe('fallback:b');
    expect(fallback).toHaveBeenCalledTimes(2);
    expect(FakeWorker.instances[0].terminated).toBe(true);
    task.dispose();
  });

  it('таймаут переводит задачу в фолбэк и убивает воркер', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const task = createWorkerTask<string, string>({
      id: 'test',
      timeoutMs: 10,
      create: () => new FakeWorker('silent') as unknown as Worker,
      fallback: value => `fallback:${value}`,
    });

    await expect(task.run('slow')).resolves.toBe('fallback:slow');
    expect(FakeWorker.instances[0].terminated).toBe(true);
    task.dispose();
  });

  it('отмена отклоняет задачу с AbortError и освобождает воркер', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const task = createWorkerTask<string, string>({
      id: 'test',
      create: () => new FakeWorker('silent') as unknown as Worker,
      fallback: () => 'fallback',
    });

    const controller = new AbortController();
    const pending = task.run('x', { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeWorker.instances[0].terminated).toBe(true);
    task.dispose();
  });

  it('не запускает уже отменённую задачу', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const fallback = vi.fn(() => 'fallback');
    const task = createWorkerTask<string, string>({
      id: 'test',
      create: () => new FakeWorker('reply') as unknown as Worker,
      fallback,
    });

    const controller = new AbortController();
    controller.abort();
    await expect(task.run('x', { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fallback).not.toHaveBeenCalled();
    expect(FakeWorker.instances).toHaveLength(0);
    task.dispose();
  });

  it('dispose идемпотентен и отклоняет очередь', async () => {
    vi.stubGlobal('Worker', undefined);
    const task = createWorkerTask<string, string>({
      id: 'test',
      create: () => new FakeWorker('silent') as unknown as Worker,
      fallback: () => new Promise<string>(() => {}),
    });

    const pending = task.run('never');
    task.dispose();
    task.dispose();
    await expect(pending).rejects.toThrow(/освобождена/);
  });
});
