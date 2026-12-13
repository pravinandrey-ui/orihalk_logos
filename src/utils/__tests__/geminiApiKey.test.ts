import { describe, it, expect, vi, beforeEach } from 'vitest';
import { executeProviderCall, resetProxyHealth } from '../llmClient';
import { fetchProviderModels } from '../modelFetcher';
import { stubWebStorage } from '../../test/helpers/storage';

/** Ключ Gemini больше не должен светиться в URL: только заголовок `x-goog-api-key`. */
const KEY = 'SECRET-GEMINI-KEY';

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  stubWebStorage();
  resetProxyHealth();
});

describe('Gemini API key transport', () => {
  it('llmClient отправляет ключ заголовком, а не в query', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ candidates: [{ content: { parts: [{ text: 'готово' }] } }], usageMetadata: {} })
    );
    vi.stubGlobal('fetch', fetchMock);

    const text = await executeProviderCall(
      'gemini',
      { apiKey: KEY, model: 'gemini-1.5-flash' },
      { systemPrompt: 's', userPrompt: 'u' }
    );

    expect(text).toBe('готово');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).not.toContain(KEY);
    expect(String(url)).not.toContain('key=');
    expect(String(url)).toContain(':generateContent');
    const headers = new Headers(init.headers as HeadersInit);
    expect(headers.get('x-goog-api-key')).toBe(KEY);
  });

  it('modelFetcher при прямом вызове тоже использует заголовок', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/health')) throw new Error('proxy offline');
      return jsonResponse({
        models: [
          {
            name: 'models/gemini-1.5-flash',
            displayName: 'Flash',
            supportedGenerationMethods: ['generateContent'],
          },
        ],
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const models = await fetchProviderModels('gemini', KEY);
    expect(models.map(model => model.id)).toContain('gemini-1.5-flash');

    const call = fetchMock.mock.calls.find(([input]) =>
      String(input).includes('generativelanguage.googleapis.com')
    );
    expect(call).toBeDefined();
    const [url, init] = call as unknown as [string, RequestInit];
    expect(url).not.toContain(KEY);
    expect(url).not.toContain('key=');
    expect(new Headers(init.headers as HeadersInit).get('x-goog-api-key')).toBe(KEY);
  });
});
