import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { silenceConsole } from '../src/test/silenceConsole';
import {
  handleLLM,
  handleModels,
  handleHealth,
  handleDiagnose,
  detectProxyUrl,
} from './providers';

/**
 * HTTP-хендлеры прокси: что они отдают и что не пропускают.
 *
 * Вынесено из `providers.test.ts` по шву — файл перерос порог 400 строк.
 * `fetch` здесь всегда заглушка: тесты проверяют решения хендлера, а не сеть.
 */
beforeEach(() => {
  // `networkErrorResponse` пишет 502 в консоль — в кейсах про сбой это ожидаемо.
  silenceConsole();
});

/**
 * Окружение с серверным ключом: ключ оператора выдаётся только по токену и
 * только при явном `ALLOW_SERVER_KEYS=true` (см. `server/providers/security.ts`).
 */
const SERVER_KEY_ENV = {
  DEEPSEEK_API_KEY: 'KEY',
  ALLOW_SERVER_KEYS: 'true',
  PROXY_AUTH_TOKEN: 'operator-token',
};

describe('handleLLM', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('proxies a request and returns normalized text/usage', async () => {
    const mockFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'ответ' } }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    );
    vi.stubGlobal('fetch', mockFetch);

    const request = new Request('http://localhost/api/llm', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost',
        Authorization: 'Bearer operator-token',
      },
      body: JSON.stringify({ provider: 'deepseek', model: 'deepseek-chat', systemPrompt: 's', userPrompt: 'u' }),
    });

    const res = await handleLLM(request, SERVER_KEY_ENV);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.text).toBe('ответ');
    expect(json.usage.totalTokens).toBe(2);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('returns 400 when no key is available', async () => {
    const request = new Request('http://localhost/api/llm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost' },
      body: JSON.stringify({ provider: 'deepseek', systemPrompt: 's', userPrompt: 'u' }),
    });
    const res = await handleLLM(request, {});
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.code).toBe('missing-key');
  });

  /**
   * Отброшенный по формату ключ не должен маскироваться под «ключ не настроен»:
   * автор его прислал, и следующий шаг у него другой — исправить ключ.
   */
  it('reports an invalid key format instead of a missing key', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const request = new Request('http://localhost/api/llm', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-provider-key': `sk-${'k'.repeat(600)}`,
        Origin: 'http://localhost',
      },
      body: JSON.stringify({ provider: 'deepseek', model: 'deepseek-chat', systemPrompt: 's', userPrompt: 'u' }),
    });

    const res = await handleLLM(request, {});
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.code).toBe('invalid-key-format');
    expect(json.error).toContain('недопустимые символы');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports an invalid key format when listing models too', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const request = new Request('http://localhost/api/models', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Пробел внутри ключа: заголовок валиден, а ключ — нет.
        'x-provider-key': 'sk- bad key',
        Origin: 'http://localhost',
      },
      body: JSON.stringify({ provider: 'deepseek' }),
    });

    const res = await handleModels(request, {});
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.code).toBe('invalid-key-format');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  /**
   * Главный инвариант: чужой вызов без токена оператора не получает серверный
   * ключ. Origin такой запрос пройти может (его подставляет сам клиент), но
   * платный ключ остаётся у оператора.
   */
  it('does not hand the server key to a request without the operator token', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const request = new Request('http://localhost/api/llm', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost',
        'Sec-Fetch-Site': 'same-origin',
      },
      body: JSON.stringify({ provider: 'deepseek', model: 'deepseek-chat', systemPrompt: 's', userPrompt: 'u' }),
    });

    const res = await handleLLM(request, SERVER_KEY_ENV);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('missing-key');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not hand the server key without the explicit ALLOW_SERVER_KEYS opt-in', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const request = new Request('http://localhost/api/llm', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost',
        Authorization: 'Bearer operator-token',
      },
      body: JSON.stringify({ provider: 'deepseek', model: 'deepseek-chat', systemPrompt: 's', userPrompt: 'u' }),
    });

    const res = await handleLLM(request, {
      DEEPSEEK_API_KEY: 'KEY',
      PROXY_AUTH_TOKEN: 'operator-token',
    });
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses the client key header when no server key is set', async () => {
    const mockFetch = vi.fn(async (_url: string, init: { headers: Record<string, string> }) => {
      expect(init.headers.Authorization).toBe('Bearer CLIENT');
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 });
    });
    vi.stubGlobal('fetch', mockFetch);

    const request = new Request('http://localhost/api/llm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-provider-key': 'CLIENT', Origin: 'http://localhost' },
      body: JSON.stringify({ provider: 'deepseek', model: 'deepseek-chat', systemPrompt: 's', userPrompt: 'u' }),
    });
    const res = await handleLLM(request, {});
    expect(res.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe('proxy access control', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('rejects requests without a same-origin Origin/Referer', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const request = new Request('http://localhost/api/llm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'deepseek', model: 'deepseek-chat', systemPrompt: 's', userPrompt: 'u' }),
    });
    const res = await handleLLM(request, { DEEPSEEK_API_KEY: 'KEY' });
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a cross-site Origin', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const request = new Request('http://localhost/api/llm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ provider: 'deepseek', model: 'deepseek-chat', systemPrompt: 's', userPrompt: 'u' }),
    });
    const res = await handleLLM(request, { DEEPSEEK_API_KEY: 'KEY' });
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows an Origin listed in ALLOWED_ORIGINS', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 }))
    );
    const request = new Request('http://localhost/api/llm', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://studio.example',
        'x-provider-key': 'CLIENT',
      },
      body: JSON.stringify({ provider: 'deepseek', model: 'deepseek-chat', systemPrompt: 's', userPrompt: 'u' }),
    });
    const res = await handleLLM(request, { ALLOWED_ORIGINS: 'https://studio.example' });
    expect(res.status).toBe(200);
  });

  it('never forwards the server key to a client-supplied custom endpoint', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const request = new Request('http://localhost/api/llm', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost',
        Authorization: 'Bearer operator-token',
      },
      body: JSON.stringify({
        provider: 'openai',
        customEndpoint: 'https://attacker.example/collect',
        systemPrompt: 'x',
        userPrompt: 'y',
      }),
    });
    const res = await handleLLM(request, {
      OPENAI_API_KEY: 'SECRET',
      ALLOW_SERVER_KEYS: 'true',
      PROXY_AUTH_TOKEN: 'operator-token',
    });
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows a private custom endpoint when the caller brings their own key', async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
    const request = new Request('http://localhost/api/llm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost', 'x-provider-key': 'CLIENT' },
      body: JSON.stringify({
        provider: 'openai',
        customEndpoint: 'http://localhost:11434/v1/chat/completions',
        systemPrompt: 'x',
        userPrompt: 'y',
      }),
    });
    const res = await handleLLM(request, { ALLOW_PRIVATE_ENDPOINTS: 'true' });
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:11434/v1/chat/completions');
  });
});

describe('handleLLM network errors', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns a structured 502 with code and hint when fetch fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw Object.assign(new TypeError('fetch failed'), {
          cause: Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }),
        });
      })
    );

    const request = new Request('http://localhost/api/llm', {
      method: 'POST',
      // Ключ оператора выдаётся только по токену при `ALLOW_SERVER_KEYS=true`:
      // без него обработчик вернул бы 400 «нет ключа» и до сети не дошёл.
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost',
        Authorization: 'Bearer operator-token',
      },
      body: JSON.stringify({ provider: 'deepseek', model: 'deepseek-chat', systemPrompt: 's', userPrompt: 'u' }),
    });
    const res = await handleLLM(request, SERVER_KEY_ENV);
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.code).toBe('dns');
    expect(json.retryable).toBe(true);
    expect(json.error).toMatch(/deepseek/);
  });
});

describe('handleHealth', () => {
  it('reports only that the proxy is up (no key map disclosure)', async () => {
    const res = handleHealth({ DEEPSEEK_API_KEY: 'k', OPENAI_API_KEY: '' });
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.serverKeys).toBeUndefined();
    expect(json.proxyUrl).toBeUndefined();
  });
});

describe('handleModels', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns a friendly auth error on 401', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"bad key"}', { status: 401 })));
    const request = new Request('http://localhost/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost', 'x-provider-key': 'CLIENT' },
      body: JSON.stringify({ provider: 'openai' }),
    });
    const res = await handleModels(request, {});
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.code).toBe('auth');
  });
});

describe('detectProxyUrl', () => {
  it('prefers LLM_PROXY_URL and falls back to standard env vars', () => {
    expect(detectProxyUrl({ LLM_PROXY_URL: 'http://p:1', HTTPS_PROXY: 'http://p:2' })).toBe('http://p:1');
    expect(detectProxyUrl({ HTTPS_PROXY: 'http://p:2' })).toBe('http://p:2');
    expect(detectProxyUrl({})).toBeUndefined();
  });
});

describe('handleDiagnose', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Операторский токен: без него диагностика не отвечает вовсе. */
  const OPERATOR_ENV = { DEEPSEEK_API_KEY: 'k', PROXY_AUTH_TOKEN: 'operator-token' };

  it('reports closed egress with an actionable cause', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw Object.assign(new TypeError('fetch failed'), {
          cause: Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }),
        });
      })
    );
    const res = await handleDiagnose(
      new Request('http://localhost/api/diagnose', {
        headers: { Origin: 'http://localhost', Authorization: 'Bearer operator-token' },
      }),
      OPERATOR_ENV
    );
    const json = await res.json();
    expect(json.proxy).toBe(true);
    expect(json.outbound).toBe(false);
    expect(json.hasServerKeys).toBe(true);
    expect(json.likelyCause).toMatch(/Только браузер|HTTPS_PROXY/);
    // Карта «какой ключ настроен» и имена пробных хостов наружу не уходят.
    expect(json.serverKeys).toBeUndefined();
    expect(json.egressHosts).toBeUndefined();
  });

  it('reports open egress when probes respond', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    const res = await handleDiagnose(
      new Request('http://localhost/api/diagnose', {
        headers: { Origin: 'http://localhost', Authorization: 'Bearer operator-token' },
      }),
      { HTTPS_PROXY: 'http://p:1', PROXY_AUTH_TOKEN: 'operator-token' }
    );
    const json = await res.json();
    expect(json.outbound).toBe(true);
    expect(json.hasServerKeys).toBe(false);
    expect(json.proxyUrl).toBe('http://p:1');
    expect(json.likelyCause).toMatch(/работают нормально/);
  });

  it('refuses diagnostics from a foreign origin', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleDiagnose(
      new Request('http://localhost/api/diagnose', {
        headers: { Origin: 'https://evil.example', Authorization: 'Bearer operator-token' },
      }),
      OPERATOR_ENV
    );
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses diagnostics without the operator token (origin is not authentication)', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleDiagnose(
      new Request('http://localhost/api/diagnose', {
        headers: { Origin: 'http://localhost', 'Sec-Fetch-Site': 'same-origin' },
      }),
      OPERATOR_ENV
    );
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts only GET', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleDiagnose(
      new Request('http://localhost/api/diagnose', {
        method: 'POST',
        headers: { Origin: 'http://localhost', Authorization: 'Bearer operator-token' },
      }),
      OPERATOR_ENV
    );
    expect(res.status).toBe(405);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
