import { describe, it, expect, vi } from 'vitest';
import {
  DEFAULT_HEADERS_TIMEOUT_MS,
  fetchUpstream,
  parseNonStream,
  extractStreamChunk,
  transformUpstreamStream,
  classifyNetworkError,
  describeHttpError,
  resolveHeadersTimeoutMs,
} from './providers';

/**
 * Разбор ответа провайдера: обычный JSON, SSE-стрим и классификация ошибок.
 *
 * Вынесено из `providers.test.ts` по шву — файл перерос порог 400 строк.
 * Сети здесь нет: стрим собирается из `ReadableStream` в памяти.
 */
describe('parseNonStream', () => {
  it('parses an OpenAI-compatible payload', () => {
    const r = parseNonStream('deepseek', {
      choices: [{ message: { content: 'привет' } }],
      usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
    });
    expect(r.text).toBe('привет');
    expect(r.usage?.totalTokens).toBe(5);
  });

  it('parses an Anthropic payload', () => {
    const r = parseNonStream('anthropic', {
      content: [{ text: 'a' }, { text: 'b' }],
      usage: { input_tokens: 1, output_tokens: 2 },
    });
    expect(r.text).toBe('ab');
    expect(r.usage?.totalTokens).toBe(3);
  });

  it('parses a Gemini payload', () => {
    const r = parseNonStream('gemini', {
      candidates: [{ content: { parts: [{ text: 'x' }, { text: 'y' }] } }],
      usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 6, totalTokenCount: 10 },
    });
    expect(r.text).toBe('xy');
    expect(r.usage?.totalTokens).toBe(10);
  });
});

describe('extractStreamChunk', () => {
  it('extracts an OpenAI-style delta', () => {
    expect(extractStreamChunk('deepseek', { choices: [{ delta: { content: 'a' } }] }).delta).toBe('a');
  });

  it('extracts Anthropic deltas and usage', () => {
    expect(extractStreamChunk('anthropic', { type: 'content_block_delta', delta: { text: 'z' } }).delta).toBe('z');
    expect(extractStreamChunk('anthropic', { type: 'message_delta', usage: { output_tokens: 7 } }).completionTokens).toBe(7);
  });

  it('extracts reasoning_content for reasoning models', () => {
    const chunk = extractStreamChunk('deepseek', {
      choices: [{ delta: { reasoning_content: 'думаю', content: '' } }],
    });
    expect(chunk.reasoning).toBe('думаю');
    expect(chunk.delta).toBe('');
  });

  it('reads the alternate reasoning field name', () => {
    const chunk = extractStreamChunk('openrouter', { choices: [{ delta: { reasoning: 'thinking' } }] });
    expect(chunk.reasoning).toBe('thinking');
  });
});

describe('transformUpstreamStream', () => {
  it('Go: отличает штатное окончание от обрыва и исчерпания лимита', async () => {
    const run = (tail: string) => new Response(transformUpstreamStream('opencodeGo',
      new Response('data: {"choices":[{"delta":{"content":"Текст"}}]}\n\n' + tail).body!
    )).text();
    expect(await run('')).toContain('поток оборвался');
    expect(await run('data: {"choices":[{"finish_reason":"length"}]}\n\ndata: [DONE]\n\n'))
      .toContain('[DONE]');
    // Провайдер может закрыть поток после finish_reason=length без [DONE]:
    // это штатный обрыв по лимиту токенов, а не потеря соединения.
    expect(await run('data: {"choices":[{"finish_reason":"length"}]}')).toContain('[DONE]');
    expect(await run('data: {"choices":[{"finish_reason":"stop"}]}')).toContain('[DONE]');
    expect(await run('data: [DONE]')).toContain('Текст');
  });
  it('не выдаёт оборванную главу за завершённую при ошибке внутри потока Go', async () => {
    const response = new Response(
      'data: {"choices":[{"delta":{"content":"Начало"}}]}\n\ndata: {"error":{"message":"Лимит"}}\n\n'
    );
    const result = await new Response(transformUpstreamStream('opencodeGo', response.body!)).text();
    expect(result).toContain('"error":"Лимит"');
    expect(result).not.toContain('[DONE]');
  });
  it('produces unified SSE with deltas, usage and DONE', async () => {
    const encoder = new TextEncoder();
    const upstream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Привет"}}]}\n\n'));
        controller.enqueue(
          encoder.encode(
            'data: {"choices":[{"delta":{"content":" мир"}}],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}\n\n'
          )
        );
        controller.close();
      },
    });

    const unified = transformUpstreamStream('deepseek', upstream);
    const text = await new Response(unified).text();

    expect(text).toContain('"delta":"Привет"');
    expect(text).toContain('"delta":" мир"');
    expect(text).toContain('"usage"');
    expect(text).toContain('data: [DONE]');
  });

  it('forwards reasoning deltas as a separate heartbeat frame', async () => {
    const encoder = new TextEncoder();
    const upstream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"reasoning_content":"размышляю"}}]}\n\n'));
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Привет"}}]}\n\n'));
        controller.close();
      },
    });

    const unified = transformUpstreamStream('deepseek', upstream);
    const text = await new Response(unified).text();

    expect(text).toContain('"reasoning":"размышляю"');
    expect(text).toContain('"delta":"Привет"');
  });

  it('emits a heartbeat frame for upstream bytes without content', async () => {
    const encoder = new TextEncoder();
    const upstream = new ReadableStream<Uint8Array>({
      start(controller) {
        // keep-alive-комментарий провайдера: байты есть, полезной нагрузки нет.
        controller.enqueue(encoder.encode(': keep-alive\n\n'));
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"к"}}]}\n\n'));
        controller.close();
      },
    });

    const unified = transformUpstreamStream('deepseek', upstream);
    const text = await new Response(unified).text();

    expect(text).toContain('"heartbeat":true');
    expect(text).toContain('"delta":"к"');
  });
});

/**
 * Ожидание заголовков апстрима.
 *
 * Таймаут вешается только на фазу получения заголовков: длинный SSE-стрим
 * генерации идёт минутами, и `AbortSignal.timeout` на весь запрос убил бы его на
 * середине главы. Проверяем оба факта: «не дождались заголовков» — отдельный код
 * `timeout`, а полученный ответ дочитывается после истечения таймера.
 */
describe('fetchUpstream: таймаут заголовков', () => {
  it('не ждёт заголовки бесконечно и отдаёт код timeout', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('The operation was aborted.', 'AbortError'))
            );
          })
      )
    );
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    const outcome = await fetchUpstream(
      'deepseek',
      'https://example.test/v1/chat/completions',
      {},
      { headersTimeoutMs: 20 }
    );

    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.response.status).toBe(504);
    const body = (await outcome.response.json()) as { code?: string; error?: string };
    expect(body.code).toBe('timeout');
    expect(body.error).toContain('deepseek');
    consoleError.mockRestore();
  });

  it('не обрывает тело после получения заголовков', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const encoder = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          async start(controller) {
            // Дольше таймаута заголовков: тело приходит уже после того, как
            // таймер снят, — именно так выглядит настоящий стрим генерации.
            await new Promise(resolve => setTimeout(resolve, 40));
            if (init?.signal?.aborted) {
              controller.error(new DOMException('aborted', 'AbortError'));
              return;
            }
            controller.enqueue(encoder.encode('поток'));
            controller.close();
          },
        });
        return new Response(body, { status: 200 });
      })
    );

    const outcome = await fetchUpstream(
      'deepseek',
      'https://example.test/v1/chat/completions',
      {},
      { headersTimeoutMs: 10 }
    );

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(await outcome.response.text()).toBe('поток');
  });
});

describe('resolveHeadersTimeoutMs', () => {
  it('по умолчанию — минута', () => {
    expect(resolveHeadersTimeoutMs({})).toBe(DEFAULT_HEADERS_TIMEOUT_MS);
    expect(resolveHeadersTimeoutMs()).toBe(DEFAULT_HEADERS_TIMEOUT_MS);
  });

  it('читает окружение и удерживает значение в коридоре 5–120 с', () => {
    expect(resolveHeadersTimeoutMs({ UPSTREAM_HEADERS_TIMEOUT_MS: '30000' })).toBe(30_000);
    expect(resolveHeadersTimeoutMs({ UPSTREAM_HEADERS_TIMEOUT_MS: '1000' })).toBe(5_000);
    expect(resolveHeadersTimeoutMs({ UPSTREAM_HEADERS_TIMEOUT_MS: '999999' })).toBe(120_000);
    expect(resolveHeadersTimeoutMs({ UPSTREAM_HEADERS_TIMEOUT_MS: 'abc' })).toBe(
      DEFAULT_HEADERS_TIMEOUT_MS
    );
  });
});

describe('classifyNetworkError', () => {
  const withCause = (message: string, code: string) =>
    Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new Error(message), { code }),
    });

  it('maps ENOTFOUND / EAI_AGAIN to dns', () => {
    expect(classifyNetworkError(withCause('getaddrinfo ENOTFOUND api.deepseek.com', 'ENOTFOUND')).code).toBe('dns');
    expect(classifyNetworkError(withCause('getaddrinfo EAI_AGAIN', 'EAI_AGAIN')).code).toBe('dns');
  });

  it('maps ECONNREFUSED to refused', () => {
    expect(classifyNetworkError(withCause('connect ECONNREFUSED 1.2.3.4:443', 'ECONNREFUSED')).code).toBe('refused');
  });

  it('maps connect timeouts to timeout', () => {
    expect(classifyNetworkError(withCause('Connect Timeout Error', 'UND_ERR_CONNECT_TIMEOUT')).code).toBe('timeout');
  });

  it('maps certificate errors to tls', () => {
    expect(
      classifyNetworkError(new Error('unable to verify the first certificate UNABLE_TO_VERIFY_LEAF_SIGNATURE')).code
    ).toBe('tls');
  });

  it('reads AggregateError errors and proxy hints', () => {
    const agg = new AggregateError([withCause('connect ECONNREFUSED', 'ECONNREFUSED')], 'fetch failed');
    expect(classifyNetworkError(agg).code).toBe('refused');
    expect(classifyNetworkError(new Error('tunnel establishment failed via PROXY')).code).toBe('proxy');
  });

  it('falls back to a generic network code with a browser-mode hint', () => {
    const info = classifyNetworkError(new TypeError('fetch failed'));
    expect(info.code).toBe('network');
    expect(info.hint).toMatch(/Только браузер/);
    expect(info.retryable).toBe(true);
  });
});

describe('describeHttpError', () => {
  it('produces a friendly auth message for 401', () => {
    const d = describeHttpError('deepseek', 401, '{"error":{"message":"Invalid API key"}}');
    expect(d.code).toBe('auth');
    expect(d.error).toMatch(/Неверный|недействительный/);
  });

  it('flags rate limiting', () => {
    expect(describeHttpError('openai', 429, '').code).toBe('rate_limit');
  });
});
