import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  flushEmergencyDraft,
  flushPendingContent,
  registerContentFlusher,
  registerEmergencyDraftFlusher,
} from '../pendingEdits';

/**
 * Два флашера lifetimes редактора: основной переносит отложенный ввод в стор,
 * аварийный — синхронно пишет черновик. Порядок важен: черновик должен
 * содержать уже актуальный текст, даже если сброс в IndexedDB не успеет.
 */

afterEach(() => {
  registerContentFlusher(null);
  registerEmergencyDraftFlusher(null);
});

describe('pendingEdits', () => {
  it('вызывает оба флашера в порядке «стор → черновик»', () => {
    const calls: string[] = [];
    registerContentFlusher(() => calls.push('content'));
    registerEmergencyDraftFlusher(() => calls.push('draft'));

    flushPendingContent();
    flushEmergencyDraft();

    expect(calls).toEqual(['content', 'draft']);
  });

  it('отказ одного флашера не ломает закрытие', () => {
    const draft = vi.fn(() => {
      throw new Error('нет квоты');
    });
    registerContentFlusher(() => {
      throw new Error('стор недоступен');
    });
    registerEmergencyDraftFlusher(draft);

    expect(() => flushPendingContent()).not.toThrow();
    expect(() => flushEmergencyDraft()).not.toThrow();
    expect(draft).toHaveBeenCalledOnce();
  });

  it('снятие регистрации убирает оба флашера', () => {
    const content = vi.fn();
    const emergency = vi.fn();
    registerContentFlusher(content);
    registerEmergencyDraftFlusher(emergency);

    registerContentFlusher(null);
    registerEmergencyDraftFlusher(null);
    flushPendingContent();
    flushEmergencyDraft();

    expect(content).not.toHaveBeenCalled();
    expect(emergency).not.toHaveBeenCalled();
  });

  it('несколько редакторов (две главы) сбрасываются все и независимо снимаются', () => {
    const calls: string[] = [];
    registerContentFlusher(() => calls.push('first'), 'left');
    registerContentFlusher(() => calls.push('second'), 'right');
    flushPendingContent();
    expect(calls).toEqual(['first', 'second']);

    registerContentFlusher(null, 'left');
    calls.length = 0;
    flushPendingContent();
    expect(calls).toEqual(['second']);
    registerContentFlusher(null, 'right');
  });
});
