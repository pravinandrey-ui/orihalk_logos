import { afterEach, expect, it, vi } from 'vitest';
import { executeProviderCall, resetProxyHealth } from '../llmClient';
import { stubWebStorage } from '../../test/helpers/storage';
import { useApiStatsStore } from '../../stores/useApiStatsStore';

afterEach(() => {
  vi.unstubAllGlobals();
  resetProxyHealth();
});

it('Go: не повторяет обрезанную по лимиту главу и не принимает её за готовую', async () => {
  stubWebStorage();
  let calls = 0;
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/health') return Response.json({ ok: true });
    calls++;
    return new Response('data: {"delta":"Первая строка"}\n\ndata: {"error":"Лимит","retryable":false}\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    });
  });
  await expect(executeProviderCall('opencodeGo', { apiKey: 'TEST', model: 'deepseek-v4.1-flash' },
    { systemPrompt: 's', userPrompt: 'u' })).rejects.toThrow('Лимит');
  expect(calls).toBe(1);
});

it('Go: параллельные запросы разных книг получают независимые непрозрачные идентификаторы', async () => {
  stubWebStorage();
  const stats = useApiStatsStore.getState();
  const sessions = new Map<string, string>();
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url === '/api/health') return Response.json({ ok: true });
    const body = JSON.parse(String(options.body));
    sessions.set(body.userPrompt, body.sessionId);
    return Response.json({ text: 'ok' });
  });
  const config = { apiKey: 'TEST', model: 'deepseek-v4.1-flash' };
  await Promise.all(['book-alpha', 'book-beta', 'book-alpha'].map((book, i) => {
    const request = stats.startRequest('writer', 'opencodeGo', config.model, true, 'text', book);
    return executeProviderCall('opencodeGo', config, { systemPrompt: 's', userPrompt: String(i) },
      { requestId: request.id });
  }));
  expect(sessions.size).toBe(3);
  expect(sessions.get('0')).toBe(sessions.get('2'));
  expect(sessions.get('0')).not.toBe(sessions.get('1'));
  for (const session of sessions.values()) expect(session).not.toContain('book-');
});

it('Go: через прокси читает обычный и потоковый ответы одной сессии, не включая reasoning в прозу', async () => {
  stubWebStorage();
  const sessions: string[] = [];
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url === '/api/health') return Response.json({ ok: true });
    expect(url).toBe('/api/llm');
    expect(new Headers(options.headers).get('x-provider-key')).toBe('TEST');
    const body = JSON.parse(String(options.body));
    expect(body.provider).toBe('opencodeGo');
    expect(body.sessionId).toBeTruthy();
    sessions.push(body.sessionId);
    expect(body.stream).toBe(true);
    if (sessions.length === 1) return Response.json({ text: 'готово' });
    return new Response('data: {"reasoning":"скрыто"}\n\ndata: {"delta":"река"}\n\ndata: [DONE]\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    });
  });
  const config = { apiKey: 'TEST', model: 'deepseek-v4.1-flash' };
  const params = { systemPrompt: 's', userPrompt: 'u' };
  expect(await executeProviderCall('opencodeGo', config, params)).toBe('готово');
  const tokens: string[] = [];
  expect(await executeProviderCall('opencodeGo', config, params, {
    stream: true, onToken: token => tokens.push(token),
  })).toBe('река');
  expect(tokens).toEqual(['река']);
  expect(sessions).toHaveLength(2);
  expect(sessions[0]).toBe(sessions[1]);
});
