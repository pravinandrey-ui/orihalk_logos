import { describe, it, expect, vi, afterEach } from 'vitest';

/**
 * Контракт сообщений воркера diff.
 *
 * Регрессия, которую он держит: воркер и клиент должны говорить в одном
 * конверте — запрос в `req`, ответ в `result.results`. Рассинхрон не падал, а
 * **молча** отдавал «изменений нет»: диалог истории терял статы отличий.
 */

interface Reply {
  id: number;
  result?: { results: unknown[] };
  error?: string;
}

interface Scope {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage: (message: Reply) => void;
}

/** Поднять воркер с подставленным `self` и снять его ответы. */
async function loadWorker(): Promise<{ scope: Scope; replies: Reply[] }> {
  const replies: Reply[] = [];
  const scope: Scope = {
    onmessage: null,
    postMessage: message => {
      replies.push(message);
    },
  };
  vi.stubGlobal('self', scope);
  vi.resetModules();
  await import('../textDiff.worker');
  return { scope, replies };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('textDiff.worker', () => {
  it('читает запрос из `req` и отвечает в `result.results`', async () => {
    const { scope, replies } = await loadWorker();

    scope.onmessage?.({
      data: { id: 7, req: { kind: 'words', pairs: [{ left: 'старый текст', right: 'новый текст' }] } },
    });

    expect(replies).toHaveLength(1);
    expect(replies[0].id).toBe(7);
    expect(replies[0].error).toBeUndefined();
    expect(replies[0].result?.results).toHaveLength(1);
  });

  it('сообщает об ошибке, когда запрос пришёл без пар', async () => {
    const { scope, replies } = await loadWorker();

    scope.onmessage?.({ data: { id: 8 } });

    expect(replies[0].error).toBeTruthy();
    expect(replies[0].result).toBeUndefined();
  });
});
