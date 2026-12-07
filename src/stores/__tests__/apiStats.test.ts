import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  vi.resetModules();
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function loadStore() {
  return import('../useApiStatsStore');
}

const requestInfo = {
  provider: 'deepseek' as const,
  model: 'deepseek-chat',
  systemPrompt: 'sys',
  userPrompt: 'usr',
  jsonMode: false,
  temperature: 0.7,
  stream: true,
};

describe('useApiStatsStore request/response capture', () => {
  it('stores the request body and the response text on finishRequest', async () => {
    const { useApiStatsStore } = await loadStore();
    const store = useApiStatsStore.getState();

    store.startRequest('Мастер прозы', 'deepseek', 'deepseek-chat', true, 'text');
    useApiStatsStore.getState().attachRequestInfo(requestInfo);
    useApiStatsStore.getState().finishRequest(
      { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
      'готовый текст'
    );

    const record = useApiStatsStore.getState().history[0];
    expect(record.responseText).toBe('готовый текст');
    expect(record.request?.userPrompt).toBe('usr');
    expect(record.request?.maxTokens).toBeUndefined();
    expect(record.status).toBe('success');
    // finishRequest закрывает активный запрос: фазы заканчиваются на последней реальной.
    expect(record.phases?.map(p => p.phase)).toEqual(['prepare']);
  });

  it('appends post-processing phases to the just finished record', async () => {
    const { useApiStatsStore } = await loadStore();
    useApiStatsStore.getState().startRequest('Критик', 'deepseek', 'deepseek-chat');
    useApiStatsStore.getState().setPhase('request');
    useApiStatsStore.getState().noteResponseChunk(120);
    useApiStatsStore.getState().finishRequest({ totalTokens: 3 }, '{"a":1}');

    useApiStatsStore.getState().setPhase('parsing');
    useApiStatsStore.getState().setPhase('done');

    const record = useApiStatsStore.getState().history[0];
    expect(record.phases?.map(p => p.phase)).toEqual([
      'prepare',
      'request',
      'receiving',
      'parsing',
      'done',
    ]);
  });

  it('truncates a response longer than the storage limit', async () => {
    const { useApiStatsStore, MAX_RECORD_RESPONSE_CHARS } = await loadStore();
    const long = 'x'.repeat(MAX_RECORD_RESPONSE_CHARS + 500);

    useApiStatsStore.getState().startRequest('Мастер прозы', 'deepseek', 'deepseek-chat');
    useApiStatsStore.getState().finishRequest({ totalTokens: 1 }, long);

    const record = useApiStatsStore.getState().history[0];
    expect(record.responseText?.length).toBe(MAX_RECORD_RESPONSE_CHARS);
    expect(record.responseTruncated).toBe(true);
  });

  it('records errors with an error phase', async () => {
    const { useApiStatsStore } = await loadStore();
    useApiStatsStore.getState().startRequest('Ревизор', 'deepseek', 'deepseek-chat');
    useApiStatsStore.getState().failRequest('Таймаут', false, 'частичный текст');

    const record = useApiStatsStore.getState().history[0];
    expect(record.status).toBe('error');
    expect(record.errorMessage).toBe('Таймаут');
    expect(record.responseText).toBe('частичный текст');
    expect(record.phases?.map(p => p.phase)).toEqual(['prepare', 'error']);
  });

  it('caps the journal at the history limit, keeping the newest entries', async () => {
    const { useApiStatsStore, API_HISTORY_LIMIT } = await loadStore();

    for (let i = 0; i < API_HISTORY_LIMIT + 5; i++) {
      useApiStatsStore.getState().startRequest(`Агент ${i}`, 'deepseek', 'deepseek-chat');
      useApiStatsStore.getState().finishRequest({ totalTokens: 1 }, `ответ ${i}`);
    }

    const history = useApiStatsStore.getState().history;
    expect(history).toHaveLength(API_HISTORY_LIMIT);
    expect(history[0].responseText).toBe(`ответ ${API_HISTORY_LIMIT + 4}`);
    expect(history[0].agentName).toBe(`Агент ${API_HISTORY_LIMIT + 4}`);
  });

  it('preserves already captured request info on failure', async () => {
    const { useApiStatsStore } = await loadStore();
    useApiStatsStore.getState().startRequest('Хранитель мира', 'deepseek', 'deepseek-chat');
    useApiStatsStore.getState().attachRequestInfo(requestInfo);
    useApiStatsStore.getState().failRequest('Ошибка API');

    const record = useApiStatsStore.getState().history[0];
    expect(record.request?.systemPrompt).toBe('sys');
    expect(record.status).toBe('error');
  });
});

/**
 * Расход по книге: агрегат `byBook` — единственный источник сумм по книге
 * (журнал ограничен 30 записями). Вызов без метки книги в него не попадает.
 */
describe('useApiStatsStore расход по книге', () => {
  it('finishRequest складывает токены, деньги и запросы в агрегат книги', async () => {
    const { useApiStatsStore } = await loadStore();
    useApiStatsStore
      .getState()
      .startRequest('Мастер прозы', 'deepseek', 'deepseek-chat', false, 'text', 'book-1');
    useApiStatsStore
      .getState()
      .finishRequest({ promptTokens: 100, completionTokens: 50, totalTokens: 150 }, 'текст');

    const spend = useApiStatsStore.getState().byBook['book-1'];
    expect(spend.requests).toBe(1);
    expect(spend.promptTokens).toBe(100);
    expect(spend.completionTokens).toBe(50);
    expect(spend.totalTokens).toBe(150);
    expect(spend.lastAt).toBeGreaterThan(0);
    expect(useApiStatsStore.getState().history[0].bookId).toBe('book-1');
  });

  it('failRequest считает сбой по книге, но не токены', async () => {
    const { useApiStatsStore } = await loadStore();
    useApiStatsStore
      .getState()
      .startRequest('Критик', 'deepseek', 'deepseek-chat', false, 'text', 'book-1');
    useApiStatsStore.getState().failRequest('Таймаут');

    const spend = useApiStatsStore.getState().byBook['book-1'];
    expect(spend.requests).toBe(1);
    expect(spend.failedRequests).toBe(1);
    expect(spend.totalTokens).toBe(0);
  });

  it('внешний вызов попадает в агрегат своей книги', async () => {
    const { useApiStatsStore } = await loadStore();
    useApiStatsStore.getState().recordExternalCall({
      agentName: 'Мастер прозы',
      agentId: 'writer',
      provider: 'deepseek',
      model: 'deepseek-chat',
      promptTokens: 40,
      completionTokens: 60,
      durationMs: 1000,
      bookId: 'book-1',
    });

    const spend = useApiStatsStore.getState().byBook['book-1'];
    expect(spend.externalRequests).toBe(1);
    // Экономия — в токенах: денег в статистике больше нет.
    expect(spend.savedTokens).toBe(100);
    // API-запросов не было: считаем только внешние.
    expect(spend.requests).toBe(0);
  });

  it('вызов без метки книги в агрегат не попадает', async () => {
    const { useApiStatsStore } = await loadStore();
    useApiStatsStore.getState().startRequest('Агент', 'deepseek', 'deepseek-chat');
    useApiStatsStore.getState().finishRequest({ totalTokens: 5 }, 'текст');

    expect(useApiStatsStore.getState().byBook).toEqual({});
    expect(useApiStatsStore.getState().history[0].bookId).toBeUndefined();
  });

  it('resetStats чистит агрегаты по книгам', async () => {
    const { useApiStatsStore } = await loadStore();
    useApiStatsStore
      .getState()
      .startRequest('Агент', 'deepseek', 'deepseek-chat', false, 'text', 'book-1');
    useApiStatsStore.getState().finishRequest({ totalTokens: 5 }, 'текст');

    useApiStatsStore.getState().resetStats();
    expect(useApiStatsStore.getState().byBook).toEqual({});
  });
});
