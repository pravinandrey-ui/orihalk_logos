import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { runStage, consumeQuotaFallback, buildExternalStagePrompt } from '../runner';
import { buildExternalPrompt } from '../../utils/externalPrompt';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { useAgentStore } from '../../stores/useAgentStore';
import type { Book } from '../../types/book';
import type { PipelineStage } from '../../types/pipeline';
import { stubWebStorage } from '../../test/helpers/storage';
import { silenceConsole } from '../../test/silenceConsole';

function makeStage(partial: Partial<PipelineStage> & { id: string }): PipelineStage {
  return {
    agentId: 'writer',
    kind: 'prose',
    label: 'Текст',
    icon: 'pen',
    enabled: true,
    ...partial,
  };
}

function makeBook(): Book {
  return {
    id: 'b1',
    title: 'Книга',
    genre: 'Фэнтези',
    synopsis: 'Синопсис',
    createdAt: 0,
    updatedAt: 0,
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [
      {
        number: 1,
        title: 'Начало',
        plan: 'План первой главы',
        content: 'Текст первой главы.',
        wordCount: 3,
        status: 'draft',
      },
    ],
  } as unknown as Book;
}

beforeEach(() => {
  stubWebStorage();
  // «Primary provider failed» и квотные фолбэки — сценарии этих кейсов, а не сигнал.
  silenceConsole();
  useSettingsStore.getState().setConnectionMode('browser');
  consumeQuotaFallback();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  consumeQuotaFallback();
});

describe('runStage external mode', () => {
  it('returns needsExternal with the assembled prompt and never calls the provider', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const stage = makeStage({ id: 'text', mode: 'external', externalChatId: 'deepseek' });
    const book = makeBook();

    const result = await runStage(book, 1, stage);

    expect(result.status).toBe('needsExternal');
    if (result.status !== 'needsExternal') throw new Error('unreachable');
    expect(result.agentId).toBe('writer');
    expect(result.responseFormat).toBe('text');

    const expected = buildExternalStagePrompt(book, stage, 1);
    expect(result.prompt).toBe(buildExternalPrompt(expected.systemPrompt, expected.userPrompt));
    expect(result.prompt).toContain('[ИНСТРУКЦИЯ ДЛЯ АССИСТЕНТА]');
    expect(result.agentName).toBe(expected.agentName);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('runStage auto mode', () => {
  it('falls back to needsExternal on a provider quota error', async () => {
    useSettingsStore.getState().updateProviderConfig('deepseek', { apiKey: 'test-key' });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":"rate limit"}', { status: 429 }))
    );

    const stage = makeStage({ id: 'text', mode: 'auto', externalChatId: 'deepseek' });
    const result = await runStage(makeBook(), 1, stage);

    expect(result.status).toBe('needsExternal');
    if (result.status !== 'needsExternal') throw new Error('unreachable');
    expect(result.prompt).toContain('[ЗАДАЧА И КОНТЕКСТ]');
    // Транспорт зафиксировал сигнал для интерактивного контура.
    expect(consumeQuotaFallback()).toBe(true);
  });

  it('still falls back to needsExternal under the pipeline channel (auto not collapsed)', async () => {
    useSettingsStore.getState().updateProviderConfig('deepseek', { apiKey: 'test-key' });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":"rate limit"}', { status: 429 }))
    );

    const stage = makeStage({ id: 'text', mode: 'auto', externalChatId: 'deepseek' });
    const result = await runStage(makeBook(), 1, stage, undefined, 'pipeline');

    expect(result.status).toBe('needsExternal');
    expect(consumeQuotaFallback()).toBe(true);
  });
});

describe('runStage run channel', () => {
  it('lets the api channel override a stage-level external mode when a key exists', async () => {
    useSettingsStore.getState().updateProviderConfig('deepseek', { apiKey: 'test-key' });

    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'Текст главы готов.' } }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    );
    vi.stubGlobal('fetch', fetchMock);

    const stage = makeStage({ id: 'text', mode: 'external', externalChatId: 'deepseek' });
    const result = await runStage(makeBook(), 1, stage, undefined, 'api');

    expect(result.status).toBe('done');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('degrades to needsExternal under the api channel when no key is configured', async () => {
    useSettingsStore.getState().updateProviderConfig('deepseek', { apiKey: '' });

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const stage = makeStage({ id: 'text', mode: 'external', externalChatId: 'deepseek' });
    const result = await runStage(makeBook(), 1, stage, undefined, 'api');

    expect(result.status).toBe('needsExternal');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('runStage маршрут модели этапа', () => {
  it('модель этапа без ключа уводит этап во внешний чат без вызова провайдера', async () => {
    useSettingsStore.getState().updateProviderConfig('openrouter', { apiKey: '' });

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const stage = makeStage({
      id: 'text',
      mode: 'api',
      model: { provider: 'openrouter', model: 'deepseek/deepseek-chat:free' },
    });
    const result = await runStage(makeBook(), 1, stage);

    expect(result.status).toBe('needsExternal');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('сбой модели этапа уводит этап во внешний чат, а не роняет прогон', async () => {
    useSettingsStore.getState().updateProviderConfig('local', {
      model: 'qwen2.5:7b',
      baseUrl: 'http://localhost:11434',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      })
    );

    const stage = makeStage({ id: 'text', mode: 'api', model: { provider: 'local' } });
    const result = await runStage(makeBook(), 1, stage);

    expect(result.status).toBe('needsExternal');
  });

  it('резерв модели этапа попадает в провенанс как фактический провайдер', async () => {
    useSettingsStore.getState().updateProviderConfig('openai', { apiKey: 'primary-key' });
    useSettingsStore.getState().updateProviderConfig('deepseek', { apiKey: 'fallback-key' });

    const fetchMock = vi.fn(async (url: unknown) => {
      const target = String(url);
      if (target.includes('api.openai.com')) return new Response('boom', { status: 400 });
      if (target.includes('api.deepseek.com')) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: 'Текст главы готов.' } }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`unexpected request: ${target}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const stage = makeStage({
      id: 'text',
      mode: 'api',
      model: { provider: 'openai', model: 'gpt-4o-mini' },
      fallbackModel: { provider: 'deepseek', model: 'deepseek-chat' },
    });
    const result = await runStage(makeBook(), 1, stage);

    expect(result.status).toBe('done');
    if (result.status !== 'done') throw new Error('unreachable');
    // Провенанс показывает резерв, который реально ответил, а не основную модель.
    expect(result.meta.provider).toBe('deepseek');
    expect(result.meta.model).toBe('deepseek-chat');
    expect(useApiStatsStore.getState().history[0]?.provider).toBe('deepseek');
  });

  it('локальная модель этапа выполняет этап и попадает в статистику как провайдер', async () => {
    useSettingsStore.getState().updateProviderConfig('local', {
      model: 'qwen2.5:7b',
      baseUrl: 'http://localhost:11434',
    });

    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'Текст главы готов.' } }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    );
    vi.stubGlobal('fetch', fetchMock);

    const stage = makeStage({
      id: 'text',
      mode: 'api',
      model: { provider: 'local', model: 'qwen2.5:7b' },
    });
    const result = await runStage(makeBook(), 1, stage);

    expect(result.status).toBe('done');
    expect(fetchMock).toHaveBeenCalled();
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain('/v1/chat/completions');
    expect(useApiStatsStore.getState().history[0]?.provider).toBe('local');
    expect(useApiStatsStore.getState().history[0]?.model).toBe('qwen2.5:7b');
  });
});

/**
 * Свой JSON-агент со схемой на этапе, правящем текст.
 *
 * В реестре схем нет ни одной схемы с полем `prose`/`text` — поэтому основной
 * путь здесь именно ошибка: схема отвечает за структуру, а не заменяет текст
 * правки. Раньше в главу уезжал `JSON.stringify(validated)`.
 */
describe('runStage: своя схема на ревизии', () => {
  const schemaJson = JSON.stringify({ title: 'Название', summary: 'Итог', suggestions: [] });

  function addSchemaAgent(): string {
    return useAgentStore.getState().addCustomAgent({
      name: 'Правщик со схемой',
      role: 'Ревизор',
      description: '',
      responseFormat: 'json',
      schemaId: 'chapterMeta',
      temperature: 0.5,
      systemPrompt: 'Верни паспорт главы.',
      inputMode: 'context',
    });
  }

  function stubProvider() {
    return vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: schemaJson } }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    );
  }

  it('схема без поля текста правки останавливает этап понятной ошибкой', async () => {
    useSettingsStore.getState().updateProviderConfig('deepseek', { apiKey: 'test-key' });
    const agentId = addSchemaAgent();
    vi.stubGlobal('fetch', stubProvider());

    const stage = makeStage({ id: 'rev', agentId, kind: 'revision', label: 'Ревизия', icon: 'wand' });

    await expect(runStage(makeBook(), 1, stage)).rejects.toThrow(/не содержит текста правки/);
  });

  it('на анализе та же схема остаётся текстом ответа', async () => {
    useSettingsStore.getState().updateProviderConfig('deepseek', { apiKey: 'test-key' });
    const agentId = addSchemaAgent();
    vi.stubGlobal('fetch', stubProvider());

    const stage = makeStage({ id: 'analysis', agentId, kind: 'analysis', label: 'Анализ', icon: 'star' });
    const result = await runStage(makeBook(), 1, stage);

    expect(result.status).toBe('done');
    if (result.status !== 'done') throw new Error('unreachable');
    if (result.result.kind !== 'analysis') throw new Error('unreachable');
    expect(result.result.text).toContain('"summary"');
  });
});
