import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetProxyHealth } from '../llmClient';
import { fetchProviderModels } from '../modelFetcher';

afterEach(() => {
  vi.unstubAllGlobals();
  resetProxyHealth();
});

describe('Каталог провайдера', () => {
  it.each(['opencodeGo', 'deepseek', 'anthropic'] as const)(
    '%s: прокси отклонил запрос — встроенные модели не выдаются за результат проверки',
    async provider => {
      vi.stubGlobal('fetch', async (url: string) => url === '/api/health'
        ? new Response()
        : new Response(JSON.stringify({ error: 'Нет доступа' }), { status: 401 }));
      await expect(fetchProviderModels(provider, 'TEST')).rejects.toThrow('Нет доступа');
    }
  );

  it('Go: напрямую получает только текстовые модели с id', async () => {
    const fetchMock = vi.fn(async (url: string) => url === '/api/health'
      ? new Response(null, { status: 404 })
      : Response.json({ data: [
        { id: 'embedding', type: 'embedding' },
        { type: 'chat', id: ' ' },
        { id: 'deepseek-v4.1-flash', type: 'chat', name: 'DeepSeek Flash' },
      ] }));
    vi.stubGlobal('fetch', fetchMock);
    const models = await fetchProviderModels('opencodeGo', 'TEST');
    expect(models.map(model => model.id)).toEqual(['deepseek-v4.1-flash']);
    expect(fetchMock.mock.calls[1][0]).toBe('https://opencode.ai/inference/go/v1/models');
  });
});
