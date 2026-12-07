import { describe, it, expect } from 'vitest';
import { createStreamCoalescer, type StreamBatch, type StreamScheduler } from '../streamCoalescer';

/** Ручной планировщик: кадр «наступает» только по `tick()`. */
function manualScheduler() {
  let queue: Array<() => void> = [];
  const schedule: StreamScheduler = run => {
    queue.push(run);
    return () => {
      queue = queue.filter(item => item !== run);
    };
  };
  return {
    schedule,
    tick() {
      const frame = queue;
      queue = [];
      for (const run of frame) run();
    },
    get pending() {
      return queue.length;
    },
  };
}

describe('createStreamCoalescer', () => {
  it('склеивает чанки в один батч за кадр', () => {
    const batches: StreamBatch[] = [];
    const frame = manualScheduler();
    const coalescer = createStreamCoalescer(batch => batches.push(batch), {
      schedule: frame.schedule,
    });

    coalescer.push('раз');
    coalescer.push(' два');
    coalescer.push(' три');
    expect(batches).toHaveLength(0);

    frame.tick();
    expect(batches).toEqual([{ text: 'раз два три', chars: 11, chunks: 3 }]);
    expect(frame.pending).toBe(0);
  });

  it('flush отдаёт хвост немедленно и отменяет кадр', () => {
    const batches: StreamBatch[] = [];
    const frame = manualScheduler();
    const coalescer = createStreamCoalescer(batch => batches.push(batch), {
      schedule: frame.schedule,
    });

    coalescer.push('a');
    coalescer.flush();
    expect(batches).toEqual([{ text: 'a', chars: 1, chunks: 1 }]);
    expect(frame.pending).toBe(0);

    frame.tick();
    expect(batches).toHaveLength(1);
  });

  it('reset выбрасывает накопленное без колбэка', () => {
    const batches: StreamBatch[] = [];
    const frame = manualScheduler();
    const coalescer = createStreamCoalescer(batch => batches.push(batch), {
      schedule: frame.schedule,
    });

    coalescer.push('a');
    coalescer.reset();
    frame.tick();
    expect(batches).toHaveLength(0);

    coalescer.push('b');
    frame.tick();
    expect(batches).toEqual([{ text: 'b', chars: 1, chunks: 1 }]);
  });

  it('addChars считает прогресс без текста (JSON-ответ)', () => {
    const batches: StreamBatch[] = [];
    const frame = manualScheduler();
    const coalescer = createStreamCoalescer(batch => batches.push(batch), {
      schedule: frame.schedule,
    });

    coalescer.addChars(120);
    coalescer.addChars(30);
    frame.tick();
    expect(batches).toEqual([{ text: '', chars: 150, chunks: 0 }]);
  });
});
