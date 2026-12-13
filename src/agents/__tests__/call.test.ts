import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { callJsonAgent, callWithFallback } from '../runner/call';
import type { CallRoute } from '../../utils/stageModelRouting';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { makeAgentConfig, makeBook } from '../../test/factories';
import { stubWebStorage } from '../../test/helpers/storage';
import { silenceConsole } from '../../test/silenceConsole';

function providerOk(text: string): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: text } }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

function httpFailure(status: number): Response {
  return new Response('boom', { status });
}

const primaryRoute: CallRoute = {
  primary: { provider: 'deepseek', config: { apiKey: 'primary', model: 'deepseek-chat' } },
  fallback: null,
  explicit: false,
};

const fallbackRoute: CallRoute = {
  primary: { provider: 'openai', config: { apiKey: 'primary', model: 'gpt-4o-mini' } },
  fallback: { provider: 'deepseek', config: { apiKey: 'fallback', model: 'deepseek-chat' } },
  explicit: false,
};

beforeEach(() => {
  stubWebStorage();
  silenceConsole();
  useSettingsStore.setState({ contextReuse: false, promptCaching: false });
  useApiStatsStore.setState(useApiStatsStore.getInitialState(), true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('callJsonAgent: повтор только на разбор JSON', () => {
  it('повторяет разбор с уточняющим промптом и возвращает валидный ответ', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(providerOk('это не JSON'))
      .mockResolvedValueOnce(
        providerOk('{"title":"Глава","summary":"Итог","suggestions":[]}')
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await callJsonAgent({
      book: makeBook(),
      agent: makeAgentConfig({ name: 'Критик', systemPrompt: 'Ты критик.' }),
      userPrompt: 'Разбери главу',
      schemaId: 'chapterMeta',
      agentName: 'Критик',
      route: primaryRoute,
    });

    expect(result.title).toBe('Глава');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const retryBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body ?? '{}'));
    expect(JSON.stringify(retryBody.messages)).toContain('не прошел валидацию');
  });

  it('повторяет ошибку Zod-валидации, а не только битый JSON', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        providerOk('{"description":"Сводка","canonFacts":"не массив","details":""}')
      )
      .mockResolvedValueOnce(
        providerOk('{"description":"Сводка","canonFacts":["факт"],"details":""}')
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await callJsonAgent({
      book: makeBook(),
      agent: makeAgentConfig({ name: 'Сжатие Библии' }),
      userPrompt: 'Сожми Библию',
      schemaId: 'bibleCompaction',
      agentName: 'Сжатие Библии',
      route: primaryRoute,
    });

    expect(result.canonFacts).toEqual(['факт']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('не повторяет транспортную ошибку 5xx как «плохой JSON»', async () => {
    const fetchMock = vi.fn(async () => httpFailure(500));
    vi.stubGlobal('fetch', fetchMock);

    const call = callJsonAgent({
      book: makeBook(),
      agent: makeAgentConfig({ name: 'Критик' }),
      userPrompt: 'Разбери главу',
      schemaId: 'chapterMeta',
      agentName: 'Критик',
      route: primaryRoute,
    });

    await expect(call).rejects.toThrow(/HTTP 500/);
    // Две попытки — это внутренний ретрай транспорта, а не второй круг
    // JSON-агента. Четыре вызова означали бы повтор провайдерской ошибки.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('не повторяет сетевой сбой как «плохой JSON»', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('fetch', fetchMock);

    const call = callJsonAgent({
      book: makeBook(),
      agent: makeAgentConfig({ name: 'Критик' }),
      userPrompt: 'Разбери главу',
      schemaId: 'chapterMeta',
      agentName: 'Критик',
      route: primaryRoute,
    });

    await expect(call).rejects.toThrow(/Failed to fetch/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('callWithFallback: журнал фактической цели', () => {
  it('успешный резерв записывается своим провайдером и моделью', async () => {
    const fetchMock = vi.fn(async (url: unknown) => {
      const target = String(url);
      if (target.includes('api.openai.com')) return httpFailure(400);
      if (target.includes('api.deepseek.com')) return providerOk('ответ резерва');
      throw new Error(`unexpected request: ${target}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const text = await callWithFallback(
      'Ты писатель.',
      'Напиши абзац.',
      0.7,
      false,
      'Мастер прозы',
      undefined,
      undefined,
      fallbackRoute,
      'book-1'
    );

    expect(text).toBe('ответ резерва');
    const record = useApiStatsStore.getState().history[0];
    expect(record.provider).toBe('deepseek');
    expect(record.model).toBe('deepseek-chat');
    expect(record.request?.provider).toBe('deepseek');
    expect(record.request?.model).toBe('deepseek-chat');
  });

  it('сбой резерва тоже записывается на его счёт, а не на основную модель', async () => {
    const fetchMock = vi.fn(async (url: unknown) => {
      const target = String(url);
      if (target.includes('api.openai.com')) return httpFailure(400);
      if (target.includes('api.deepseek.com')) return httpFailure(400);
      throw new Error(`unexpected request: ${target}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const call = callWithFallback(
      'Ты писатель.',
      'Напиши абзац.',
      0.7,
      false,
      'Мастер прозы',
      undefined,
      undefined,
      fallbackRoute,
      'book-1'
    );

    await expect(call).rejects.toThrow(/fallback-провайдера/);
    const record = useApiStatsStore.getState().history[0];
    expect(record.provider).toBe('deepseek');
    expect(record.model).toBe('deepseek-chat');
    expect(record.request?.provider).toBe('deepseek');
  });
});
