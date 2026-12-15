import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { executeProviderCall, resetProxyHealth, isQuotaError } from '../llmClient';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { stubWebStorage } from '../../test/helpers/storage';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const providerOk = () =>
  jsonResponse({
    choices: [{ message: { content: 'готово' } }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  });

beforeEach(() => {
  stubWebStorage();
  resetProxyHealth();
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetProxyHealth();
});

/**
 * Транспорт вызова модели.
 *
 * Провайдеры вызываются напрямую из браузера: ключ и промпт не покидают вкладку
 * пользователя, поэтому в пути вызова нет ни проверки `/api/health`, ни самого
 * `/api/llm`. Поле `connectionMode` осталось в настройках только ради
 * совместимости хранилища и на выбор транспорта не влияет. Прокси обслуживает
 * лишь список моделей (`modelFetcher`, `/api/models`).
 */
describe('executeProviderCall transport selection', () => {
  const directCall = () =>
    executeProviderCall(
      'deepseek',
      { apiKey: 'K', model: 'deepseek-chat' },
      { systemPrompt: 's', userPrompt: 'u' }
    );

  it('browser mode calls the provider directly and never touches the proxy', async () => {
    useSettingsStore.getState().setConnectionMode('browser');

    const fetchMock = vi.fn(async (url: unknown) => {
      const u = String(url);
      if (u.includes('api.deepseek.com')) return providerOk();
      throw new Error(`unexpected request: ${u}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const text = await directCall();

    expect(text).toBe('готово');
    const urls = fetchMock.mock.calls.map(c => String(c[0]));
    expect(urls.some(u => u.includes('/api/llm'))).toBe(false);
    expect(urls.some(u => u.includes('api.deepseek.com'))).toBe(true);
  });

  it('auto mode goes straight to the provider without a proxy health check', async () => {
    useSettingsStore.getState().setConnectionMode('auto');

    const fetchMock = vi.fn(async (url: unknown) => {
      const u = String(url);
      if (u.includes('api.deepseek.com')) return providerOk();
      throw new Error(`unexpected request: ${u}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const text = await directCall();

    expect(text).toBe('готово');
    const urls = fetchMock.mock.calls.map(c => String(c[0]));
    expect(urls.some(u => u.includes('/api/health'))).toBe(false);
    expect(urls.some(u => u.includes('/api/llm'))).toBe(false);
    expect(urls.some(u => u.includes('api.deepseek.com'))).toBe(true);
  });

  it('ignores the legacy proxy mode and calls the provider directly', async () => {
    useSettingsStore.getState().setConnectionMode('proxy');

    const fetchMock = vi.fn(async (url: unknown) => {
      const u = String(url);
      if (u.includes('api.deepseek.com')) return providerOk();
      throw new Error(`unexpected request: ${u}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const text = await directCall();

    expect(text).toBe('готово');
    const urls = fetchMock.mock.calls.map(c => String(c[0]));
    expect(urls.some(u => u.includes('/api/'))).toBe(false);
    expect(urls.some(u => u.includes('api.deepseek.com'))).toBe(true);
  });

  it('surfaces an upstream error as is, without a proxy retry', async () => {
    useSettingsStore.getState().setConnectionMode('proxy');

    const fetchMock = vi.fn(async (url: unknown) => {
      const u = String(url);
      if (u.includes('api.deepseek.com')) return jsonResponse({ error: 'модель недоступна' }, 400);
      throw new Error(`unexpected request: ${u}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(directCall()).rejects.toThrow(/HTTP 400/);

    const urls = fetchMock.mock.calls.map(c => String(c[0]));
    expect(urls.some(u => u.includes('/api/'))).toBe(false);
  });
});

describe('isQuotaError', () => {
  it('detects HTTP 429 and 402 by status', () => {
    expect(isQuotaError({ status: 429, message: 'Too Many Requests' })).toBe(true);
    expect(isQuotaError({ status: 402, message: 'Payment Required' })).toBe(true);
  });

  it('detects the insufficient_quota provider code', () => {
    expect(isQuotaError({ code: 'insufficient_quota', message: 'quota exceeded' })).toBe(true);
  });

  it('detects quota wording in the message text', () => {
    expect(isQuotaError(new Error('HTTP 429: rate limit reached'))).toBe(true);
    expect(isQuotaError(new Error('OpenAI: You exceeded your current quota'))).toBe(true);
  });

  it('ignores unrelated errors and empty values', () => {
    expect(isQuotaError({ status: 500, message: 'internal server error' })).toBe(false);
    expect(isQuotaError(null)).toBe(false);
    expect(isQuotaError(undefined)).toBe(false);
    expect(isQuotaError('')).toBe(false);
  });
});

describe('executeProviderCall streaming', () => {
  const encoder = new TextEncoder();
  const sseResponse = (chunks: string[]) =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
          controller.close();
        },
      }),
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
    );

  it('asks the provider for a stream and reports deltas as they arrive', async () => {
    let sentBody: Record<string, unknown> = {};
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      sentBody = JSON.parse(String(init?.body));
      return sseResponse([
        'data: {"choices":[{"delta":{"content":"На"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"чало"}}]}\n\n',
        // Последний кадр без завершающего перевода строки: текст не теряется.
        'data: {"choices":[{"delta":{"content":" конца"}}],"usage":{"prompt_tokens":1,"completion_tokens":2,"total_tokens":3}}',
      ]);
    });
    vi.stubGlobal('fetch', fetchMock);

    const tokens: string[] = [];
    const text = await executeProviderCall(
      'deepseek',
      { apiKey: 'K', model: 'deepseek-chat' },
      { systemPrompt: 's', userPrompt: 'u' },
      { stream: true, onToken: chunk => tokens.push(chunk) }
    );

    expect(sentBody.stream).toBe(true);
    expect(sentBody.stream_options).toEqual({ include_usage: true });
    expect(tokens.join('')).toBe('Начало конца');
    expect(text).toBe('Начало конца');
  });

  it('does not stream when the caller did not ask for it', async () => {
    let sentBody: Record<string, unknown> = {};
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      sentBody = JSON.parse(String(init?.body));
      return providerOk();
    });
    vi.stubGlobal('fetch', fetchMock);

    await executeProviderCall('deepseek', { apiKey: 'K', model: 'deepseek-chat' }, { systemPrompt: 's', userPrompt: 'u' });

    expect(sentBody.stream).toBeUndefined();
  });

  it('разбирает обычный JSON, если сервер проигнорировал `stream: true`', async () => {
    // Часть прокси и локальных серверов не умеет поток: формат определяется по
    // `content-type`, а не по отправленному флагу.
    vi.stubGlobal('fetch', vi.fn(async () => providerOk()));

    const text = await executeProviderCall(
      'deepseek',
      { apiKey: 'K', model: 'deepseek-chat' },
      { systemPrompt: 's', userPrompt: 'u' },
      { stream: true }
    );

    expect(text).toBe('готово');
  });

  it('читает кадры потока, даже если `content-type` не объявляет поток', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('data: {"choices":[{"delta":{"content":"Привет"}}]}\n\n')
      )
    );

    const text = await executeProviderCall(
      'deepseek',
      { apiKey: 'K', model: 'deepseek-chat' },
      { systemPrompt: 's', userPrompt: 'u' },
      { stream: true }
    );

    expect(text).toBe('Привет');
  });

  /**
   * Пустой ответ — сбойная попытка, а не результат: проверка живёт внутри
   * повторяемой единицы, поэтому «молчащий» провайдер спрашивается ещё раз тем
   * же `withRetry` (до двух попыток с паузой 700 мс). Между попытками тест
   * платит эту паузу реальным временем — она часть контракта.
   */
  it('второй запрос после пустого потока возвращает текст — без ошибки', async () => {
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;
      if (calls === 1) return sseResponse([]);
      return sseResponse([
        'data: {"choices":[{"delta":{"content":"На"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"чало"}}]}\n\n',
      ]);
    });
    vi.stubGlobal('fetch', fetchMock);

    const tokens: string[] = [];
    const text = await executeProviderCall(
      'deepseek',
      { apiKey: 'K', model: 'deepseek-chat' },
      { systemPrompt: 's', userPrompt: 'u' },
      { stream: true, onToken: chunk => tokens.push(chunk) }
    );

    expect(text).toBe('Начало');
    expect(tokens.join('')).toBe('Начало');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('пустой поток дважды — ошибка провайдера с числом попыток', async () => {
    const fetchMock = vi.fn(async () => sseResponse([]));
    vi.stubGlobal('fetch', fetchMock);

    const call = executeProviderCall(
      'deepseek',
      { apiKey: 'K', model: 'deepseek-chat' },
      { systemPrompt: 's', userPrompt: 'u' },
      { stream: true }
    );

    await expect(call).rejects.toThrow(/пустой ответ/);
    await expect(call).rejects.toThrow(/попыток: 2/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('оборванный поток повторяется ограниченно и возвращает следующий ответ', async () => {
    vi.useFakeTimers();
    try {
      let calls = 0;
      const fetchMock = vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          const body = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(
                encoder.encode('data: {"choices":[{"delta":{"content":"Нача"}}]}\n\n')
              );
              controller.error(new Error('connection reset'));
            },
          });
          return new Response(body, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }
        return sseResponse([
          'data: {"choices":[{"delta":{"content":"Готово"}}]}\n\n',
        ]);
      });
      vi.stubGlobal('fetch', fetchMock);

      const call = executeProviderCall(
        'deepseek',
        { apiKey: 'K', model: 'deepseek-chat' },
        { systemPrompt: 's', userPrompt: 'u' },
        { stream: true }
      );
      const assertion = expect(call).resolves.toBe('Готово');
      await vi.advanceTimersByTimeAsync(700);
      await assertion;
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('обычный (не потоковый) пустой ответ тоже повторяется и не считается успехом', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn(async () =>
        jsonResponse({ choices: [{ message: { content: '   ' } }] })
      );
      vi.stubGlobal('fetch', fetchMock);

      const call = executeProviderCall(
        'deepseek',
        { apiKey: 'K', model: 'deepseek-chat' },
        { systemPrompt: 's', userPrompt: 'u' }
      );
      const assertion = expect(call).rejects.toThrow(/пустой ответ/);
      await vi.advanceTimersByTimeAsync(700);
      await assertion;
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('HTTP 429 ограничен двумя попытками и не уходит в бесконечный повтор', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn(
        async () =>
          new Response('{"error":"rate limit"}', {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          })
      );
      vi.stubGlobal('fetch', fetchMock);

      const call = executeProviderCall(
        'deepseek',
        { apiKey: 'K', model: 'deepseek-chat' },
        { systemPrompt: 's', userPrompt: 'u' }
      );
      const assertion = expect(call).rejects.toThrow(/HTTP 429/);
      await vi.advanceTimersByTimeAsync(700);
      await assertion;
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('отмена между попытками не запускает повтор', async () => {
    // Автор прервал прогон, пока транспорт собирался спросить провайдера снова:
    // второй запрос не уходит, а токены не тратятся.
    const controller = new AbortController();
    const fetchMock = vi.fn(async () => {
      controller.abort();
      return sseResponse([]);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      executeProviderCall(
        'deepseek',
        { apiKey: 'K', model: 'deepseek-chat' },
        { systemPrompt: 's', userPrompt: 'u' },
        { stream: true, signal: controller.signal }
      )
    ).rejects.toThrow();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

/**
 * Две границы времени: общий лимит и тишина в потоке. Тесты на фейковых
 * таймерах: реальные минуты ждать нельзя, а логика — в перезапуске таймера
 * кадром.
 */
describe('executeProviderCall: idle-таймаут потока', () => {
  const encoder = new TextEncoder();
  /** 10 минут общего лимита → 2,5 минуты (150 с) тишины. */
  const config = { apiKey: 'K', model: 'deepseek-chat', timeoutMs: 600_000 };

  afterEach(() => {
    vi.useRealTimers();
  });

  function endlessStream(signal?: AbortSignal | null): Response {
    const holder: { current: ReadableStreamDefaultController<Uint8Array> | null } = {
      current: null,
    };
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        holder.current = controller;
      },
    });
    // Настоящий fetch при отмене рвёт тело: иначе `reader.read()` ждал бы вечно.
    signal?.addEventListener('abort', () => {
      holder.current?.error(new DOMException('aborted', 'AbortError'));
    });
    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    });
  }

  it('тишина дольше лимита рвёт соединение по idle-границе', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init?: RequestInit) => endlessStream(init?.signal))
    );

    const call = executeProviderCall(
      'deepseek',
      config,
      { systemPrompt: 's', userPrompt: 'u' },
      { stream: true }
    );
    const assertion = expect(call).rejects.toThrow(/таймаут 3 мин/);

    await vi.advanceTimersByTimeAsync(150_000);
    await assertion;
  });

  it('общий таймаут не повторяет запрос и сообщает о времени ожидания', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn(
        (_url: unknown, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError'))
            );
          })
      );
      vi.stubGlobal('fetch', fetchMock);

      const call = executeProviderCall(
        'deepseek',
        { apiKey: 'K', model: 'deepseek-chat', timeoutMs: 60_000 },
        { systemPrompt: 's', userPrompt: 'u' }
      );
      const assertion = expect(call).rejects.toThrow(/таймаут 1 мин/);
      await vi.advanceTimersByTimeAsync(60_000);
      await assertion;
      // Таймаут — не повод платить вторым запросом.
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('кадр продлевает тишину: суммарно поток живёт дольше idle-лимита', async () => {
    vi.useFakeTimers();
    let aborted: ReadableStreamDefaultController<Uint8Array> | null = null;
    const fetchMock = vi.fn(async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          aborted = controller;
          // Кадры с шагом 100 с при лимите тишины 150 с: по одному такой разрыв
          // безопасен, а суммарно поток живёт 290 с.
          setTimeout(
            () => controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"На"}}]}\n\n')),
            100_000
          );
          setTimeout(
            () => controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"чало"}}]}\n\n')),
            200_000
          );
          setTimeout(() => controller.close(), 290_000);
        },
      });
      return new Response(body, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const call = executeProviderCall(
      'deepseek',
      config,
      { systemPrompt: 's', userPrompt: 'u' },
      { stream: true }
    );

    await vi.advanceTimersByTimeAsync(290_000);

    await expect(call).resolves.toBe('Начало');
    expect(aborted).not.toBeNull();
  });
});

describe('retryDelayMs: пауза перед повтором', () => {
  it('уважает Retry-After и растёт по степени двойки для остальных сбоев', async () => {
    const { retryDelayMs } = await import('../llmClient');
    expect(retryDelayMs({ status: 429, retryAfterMs: 90_000, message: 'rate' }, 0)).toBe(90_000);
    expect(retryDelayMs({ status: 429, message: 'rate' }, 2)).toBe(2_800);
    expect(retryDelayMs({ message: 'network' }, 0)).toBe(700);
    expect(retryDelayMs({ status: 400, message: 'bad request' }, 0)).toBeNull();
  });
});
