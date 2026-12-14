import { describe, it, expect } from 'vitest';
import { buildUpstreamRequest, isCanonicalEndpoint } from './providers';
import { normalizeEndpoint } from './providers/registry';

/**
 * Сборка запроса к провайдеру и защита от SSRF.
 *
 * Файл отделён от остальных кейсов прокси: `providers.test.ts` перерос порог
 * 400 строк, и шов прошёл по смыслу — здесь только «как собирается апстрим-запрос
 * и куда ему разрешено ходить», без сети, стримов и HTTP-хендлеров.
 */
describe('buildUpstreamRequest', () => {
  it('builds a DeepSeek chat request with json mode and temperature', () => {
    const req = buildUpstreamRequest(
      'deepseek',
      { model: 'deepseek-chat', systemPrompt: 'sys', userPrompt: 'usr', jsonMode: true, temperature: 0.5 },
      'KEY',
      false
    );
    expect(req.url).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(req.headers.Authorization).toBe('Bearer KEY');
    const body = JSON.parse(req.body);
    expect(body.model).toBe('deepseek-chat');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.temperature).toBe(0.5);
    expect(body.messages[0]).toEqual({ role: 'system', content: 'sys' });
    expect(body.stream).toBe(false);
  });

  it('identifies the Go client and preserves the conversation for streaming', () => {
    const req = buildUpstreamRequest(
      'opencodeGo',
      { model: 'deepseek-v4.1-flash', systemPrompt: 'sys', userPrompt: 'usr', sessionId: 'test-session' },
      'GO_KEY',
      true
    );
    expect(req.url).toBe('https://opencode.ai/inference/go/openai/v1/chat/completions');
    expect(req.headers.Authorization).toBe('Bearer GO_KEY');
    expect(req.headers['x-opencode-session']).toBe('test-session');
    expect(req.headers['User-Agent']).toBe('orichalc-logos');
    expect(JSON.parse(req.body).stream_options).toEqual({ include_usage: true });
    expect(JSON.parse(req.body).model).toBe('deepseek-v4.1-flash');
  });

  it('drops json mode and temperature for DeepSeek reasoner', () => {
    const req = buildUpstreamRequest(
      'deepseek',
      { model: 'deepseek-reasoner', systemPrompt: 's', userPrompt: 'u', jsonMode: true, temperature: 0.5 },
      'KEY',
      false
    );
    const body = JSON.parse(req.body);
    expect(body.response_format).toBeUndefined();
    expect(body.temperature).toBeUndefined();
  });

  it('builds an Anthropic request with the version header', () => {
    const req = buildUpstreamRequest(
      'anthropic',
      { model: 'claude-3-5-sonnet-20241022', systemPrompt: 's', userPrompt: 'u' },
      'AK',
      false
    );
    expect(req.url).toBe('https://api.anthropic.com/v1/messages');
    expect(req.headers['x-api-key']).toBe('AK');
    expect(req.headers['anthropic-version']).toBe('2023-06-01');
    expect(JSON.parse(req.body).system).toBe('s');
  });

  it('builds a streaming Gemini request with alt=sse and the key in a header', () => {
    const req = buildUpstreamRequest(
      'gemini',
      { model: 'gemini-1.5-flash', systemPrompt: 's', userPrompt: 'u' },
      'GK',
      true
    );
    expect(req.url).toContain(':streamGenerateContent');
    expect(req.url).toContain('alt=sse');
    expect(req.url).not.toContain('key=');
    expect(req.headers['x-goog-api-key']).toBe('GK');
  });

  it('ignores private custom endpoints by default', () => {
    const req = buildUpstreamRequest(
      'openai',
      { model: 'gpt-4o', systemPrompt: 's', userPrompt: 'u', customEndpoint: 'http://localhost:1234/v1/chat/completions' },
      'K',
      false
    );
    expect(req.url).toBe('https://api.openai.com/v1/chat/completions');
  });

  it('passes request.messages through for OpenAI-compatible providers', () => {
    const req = buildUpstreamRequest(
      'openai',
      {
        model: 'gpt-4o',
        systemPrompt: 'sys',
        userPrompt: 'usr',
        messages: [
          { role: 'system', content: 'S' },
          { role: 'user', content: 'U1' },
          { role: 'assistant', content: 'A1' },
          { role: 'user', content: 'U2' },
        ],
      },
      'K',
      false
    );
    const body = JSON.parse(req.body);
    expect(body.messages).toEqual([
      { role: 'system', content: 'S' },
      { role: 'user', content: 'U1' },
      { role: 'assistant', content: 'A1' },
      { role: 'user', content: 'U2' },
    ]);
  });

  it('adds cache_control to the Anthropic system block when cacheStablePrefix is set', () => {
    const req = buildUpstreamRequest(
      'anthropic',
      { model: 'claude-3-5-sonnet-20241022', systemPrompt: 'SYS', userPrompt: 'U', cacheStablePrefix: true },
      'K',
      false
    );
    const body = JSON.parse(req.body);
    expect(Array.isArray(body.system)).toBe(true);
    expect(body.system[0].text).toBe('SYS');
    expect(body.system[0].cache_control).toEqual({ type: 'ephemeral' });
  });

  it('filters system messages out of the Anthropic messages array', () => {
    const req = buildUpstreamRequest(
      'anthropic',
      {
        model: 'claude-3-5-sonnet-20241022',
        systemPrompt: 'SYS',
        userPrompt: 'U',
        messages: [
          { role: 'system', content: 'SYS' },
          { role: 'user', content: 'U1' },
          { role: 'assistant', content: 'A1' },
        ],
      },
      'K',
      false
    );
    const body = JSON.parse(req.body);
    expect(body.messages).toEqual([
      { role: 'user', content: 'U1' },
      { role: 'assistant', content: 'A1' },
    ]);
  });

  it('combines messages into a single Gemini text block with role labels', () => {
    const req = buildUpstreamRequest(
      'gemini',
      {
        model: 'gemini-1.5-flash',
        systemPrompt: 'SYS',
        userPrompt: 'U',
        messages: [
          { role: 'system', content: 'SYS' },
          { role: 'user', content: 'U1' },
        ],
      },
      'K',
      false
    );
    const body = JSON.parse(req.body);
    const text = body.contents[0].parts[0].text;
    expect(text).toContain('[SYSTEM]');
    expect(text).toContain('[USER]');
    expect(text).toContain('U1');
  });

  it('keeps default system+user messages when request.messages is absent', () => {
    const req = buildUpstreamRequest(
      'openai',
      { model: 'gpt-4o', systemPrompt: 'sys', userPrompt: 'usr' },
      'K',
      false
    );
    const body = JSON.parse(req.body);
    expect(body.messages).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'usr' },
    ]);
  });

  it('omits max_tokens for OpenAI-compatible providers when the limit is unlimited', () => {
    for (const provider of ['openai', 'deepseek', 'openrouter'] as const) {
      const req = buildUpstreamRequest(provider, { model: 'm', systemPrompt: 's', userPrompt: 'u' }, 'K', false);
      expect(JSON.parse(req.body).max_tokens).toBeUndefined();
    }
  });

  it('omits maxOutputTokens for Gemini when the limit is unlimited', () => {
    const req = buildUpstreamRequest('gemini', { model: 'gemini-1.5-flash', systemPrompt: 's', userPrompt: 'u' }, 'K', false);
    expect(JSON.parse(req.body).generationConfig.maxOutputTokens).toBeUndefined();
  });

  it('sends an explicit maxTokens when provided', () => {
    const req = buildUpstreamRequest(
      'deepseek',
      { model: 'deepseek-chat', systemPrompt: 's', userPrompt: 'u', maxTokens: 1234 },
      'K',
      false
    );
    expect(JSON.parse(req.body).max_tokens).toBe(1234);
  });

  /**
   * `:free` — часть идентификатора модели, а не надстройка прокси.
   *
   * Раньше прокси дописывал суффикс любой модели OpenRouter, и выбранная
   * платная модель молча подменялась бесплатной. Выбор варианта живёт в
   * настройках клиента, прокси отправляет модель как есть.
   */
  it('sends the OpenRouter model exactly as chosen — without a forced `:free`', () => {
    const req = buildUpstreamRequest(
      'openrouter',
      { model: 'anthropic/claude-3.5-sonnet', systemPrompt: 's', userPrompt: 'u' },
      'K',
      false
    );
    expect(JSON.parse(req.body).model).toBe('anthropic/claude-3.5-sonnet');
  });

  it('does not double the `:free` suffix', () => {
    const req = buildUpstreamRequest(
      'openrouter',
      { model: 'meta-llama/llama-3.3-70b-instruct:free', systemPrompt: 's', userPrompt: 'u' },
      'K',
      false
    );
    expect(JSON.parse(req.body).model).toBe('meta-llama/llama-3.3-70b-instruct:free');
  });

  it('keeps the free default when OpenRouter gets no model', () => {
    const req = buildUpstreamRequest('openrouter', { systemPrompt: 's', userPrompt: 'u' }, 'K', false);
    expect(JSON.parse(req.body).model).toBe('meta-llama/llama-3.3-70b-instruct:free');
  });

  it('always sends max_tokens for Anthropic, falling back to the model ceiling', () => {
    const unlimited = buildUpstreamRequest(
      'anthropic',
      { model: 'claude-3-5-sonnet-20241022', systemPrompt: 's', userPrompt: 'u' },
      'K',
      false
    );
    expect(JSON.parse(unlimited.body).max_tokens).toBe(8192);

    const explicit = buildUpstreamRequest(
      'anthropic',
      { model: 'claude-3-5-sonnet-20241022', systemPrompt: 's', userPrompt: 'u', maxTokens: 512 },
      'K',
      false
    );
    expect(JSON.parse(explicit.body).max_tokens).toBe(512);
  });
});

describe('isCanonicalEndpoint (server-key endpoint gate)', () => {
  it('accepts only the provider canonical origin', () => {
    expect(isCanonicalEndpoint('openai', 'https://api.openai.com/v1/chat/completions')).toBe(true);
    expect(isCanonicalEndpoint('openai', 'https://api.openai.com.evil.example/v1')).toBe(false);
    expect(isCanonicalEndpoint('deepseek', 'https://api.openai.com/v1')).toBe(false);
    expect(isCanonicalEndpoint('gemini', 'https://generativelanguage.googleapis.com/v1beta/models')).toBe(true);
  });
});

describe('SSRF hardening of custom endpoints', () => {
  const openaiDefault = 'https://api.openai.com/v1/chat/completions';

  it('blocks IPv6 loopback, IPv4-mapped and metadata endpoints', () => {
    const cases = [
      'http://[::1]:11434/v1/chat/completions',
      'http://[::ffff:127.0.0.1]/v1/chat/completions',
      'http://169.254.169.254/latest/meta-data',
      'http://metadata.google.internal/',
      'http://foo.internal/v1',
      'http://127.0.0.1:8080/v1',
    ];
    for (const customEndpoint of cases) {
      const req = buildUpstreamRequest('openai', { customEndpoint }, 'K', false);
      expect(req.url).toBe(openaiDefault);
    }
  });

  /**
   * Хвостовая точка — валидная форма того же имени (`localhost.` резолвится как
   * `localhost`), и до нормализации она обходила весь список приватных хостов.
   */
  it('blocks trailing-dot forms of private hosts', () => {
    const cases = [
      'http://localhost.:11434/v1/chat/completions',
      'http://metadata.google.internal./computeMetadata/v1/instance',
      'http://foo.internal./v1',
      'http://127.0.0.1.:8080/v1',
      'http://localhost.../v1',
    ];
    for (const customEndpoint of cases) {
      const req = buildUpstreamRequest('openai', { customEndpoint }, 'K', false);
      expect(req.url).toBe(openaiDefault);
    }
  });

  it('keeps public hosts reachable after normalization', () => {
    expect(normalizeEndpoint('https://api.example.com/v1/chat')).toBe(
      'https://api.example.com/v1/chat'
    );
    expect(normalizeEndpoint('https://api.example.com./v1')).toBe('https://api.example.com./v1');
  });
});
