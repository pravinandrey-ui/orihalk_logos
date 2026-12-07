import { describe, it, expect, vi, afterEach } from 'vitest';

/**
 * Контракт сообщений воркера разбора ответа модели: запрос в `req`, результат в
 * `result.value`. Проверяем обе стороны конверта — иначе воркер отвечает
 * «значением», клиент читает `undefined` и теряет разобранный ответ.
 */

interface Reply {
  id: number;
  result?: { value?: { description?: string } };
  error?: string;
}

interface Scope {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage: (message: Reply) => void;
}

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
  await import('../jsonStage.worker');
  return { scope, replies };
}

const VALID_RAW = '```json\n{"description":"сжато","canonFacts":["факт"],"details":"лор"}\n```';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('jsonStage.worker', () => {
  it('читает запрос из `req` и отдаёт значение в `result.value`', async () => {
    const { scope, replies } = await loadWorker();

    scope.onmessage?.({ data: { id: 3, req: { raw: VALID_RAW, schemaId: 'bibleCompaction' } } });

    expect(replies).toHaveLength(1);
    expect(replies[0].id).toBe(3);
    expect(replies[0].error).toBeUndefined();
    expect(replies[0].result?.value?.description).toBe('сжато');
  });

  it('сообщает об ошибке, когда запрос пришёл без текста ответа', async () => {
    const { scope, replies } = await loadWorker();

    scope.onmessage?.({ data: { id: 4 } });

    expect(replies[0].error).toBeTruthy();
    expect(replies[0].result).toBeUndefined();
  });
});
