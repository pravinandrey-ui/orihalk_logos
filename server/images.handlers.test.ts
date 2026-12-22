import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleImages, handleImageModels } from './images';

const realFetch = globalThis.fetch;

afterEach(() => {
  vi.stubGlobal('fetch', realFetch);
});

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('http://127.0.0.1:32103/api/images', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describe('handleImages', () => {
  it('локальный FLUX работает без ключа и отдаёт base64', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ data: [{ b64_json: 'aGVsbG8=' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    const response = await handleImages(
      post({ provider: 'local', baseUrl: 'http://127.0.0.1:19002', model: 'FLUX.2-klein-4B', prompt: 'a room' })
    );
    expect(response.status).toBe(200);
    const data = (await response.json()) as { data: Array<{ b64_json: string }> };
    expect(data.data[0].b64_json).toBe('aGVsbG8=');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:19002/v1/images/generations');
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('OpenAI без ключа — понятная ошибка до сети', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const response = await handleImages(
      post({ provider: 'openai', model: 'gpt-image-1', prompt: 'a room' })
    );
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('скачивает URL-ответ в base64', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/images/generations')) {
        return new Response(JSON.stringify({ data: [{ url: 'http://127.0.0.1:19002/file.png' }] }), {
          status: 200,
        });
      }
      return new Response(new Uint8Array([104, 105]), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const response = await handleImages(post({ provider: 'local', baseUrl: 'http://127.0.0.1:19002', model: 'FLUX.2-klein-4B', prompt: 'a room' }));
    expect(response.status).toBe(200);
    const data = (await response.json()) as { data: Array<{ b64_json: string }> };
    expect(data.data[0].b64_json).toBe(btoa('hi'));
  });

  it('не скачивает приватный URL из ответа генератора', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/images/generations')) {
        return new Response(
          JSON.stringify({ data: [{ url: 'http://169.254.169.254/latest/meta-data/' }] }),
          { status: 200 }
        );
      }
      return new Response('secret', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const response = await handleImages(post({ provider: 'local', baseUrl: 'http://127.0.0.1:19002', model: 'FLUX.2-klein-4B', prompt: 'a room' }));
    expect(response.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('не пропускает чужой хост в локальном провайдере', async () => {
    const response = await handleImages(
      post({ provider: 'local', baseUrl: 'https://example.com', prompt: 'a room' })
    );
    expect(response.status).toBe(400);
  });

  it('не пропускает приватный IPv6 и редирект при скачивании изображения', async () => {
    const ipv6Fetch = vi.fn(async (url: string) => {
      if (url.includes('/images/generations')) {
        return new Response(JSON.stringify({ data: [{ url: 'http://[fe80::1]/file.png' }] }), {
          status: 200,
        });
      }
      return new Response(new Uint8Array([1]), { status: 200 });
    });
    vi.stubGlobal('fetch', ipv6Fetch);
    const response = await handleImages(
      post({
        provider: 'local',
        baseUrl: 'http://127.0.0.1:19002',
        model: 'FLUX.2-klein-4B',
        prompt: 'a room',
      })
    );
    expect(response.status).toBe(502);
    expect(ipv6Fetch).toHaveBeenCalledTimes(1);
  });

  it('не скачивает изображение с редиректом и слишком большим content-length', async () => {
    const redirectFetch = vi.fn(async (url: string) => {
      if (url.includes('/images/generations')) {
        return new Response(
          JSON.stringify({ data: [{ url: 'http://127.0.0.1:19002/file.png' }] }),
          { status: 200 }
        );
      }
      return new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/' } });
    });
    vi.stubGlobal('fetch', redirectFetch);
    const first = await handleImages(
      post({
        provider: 'local',
        baseUrl: 'http://127.0.0.1:19002',
        model: 'FLUX.2-klein-4B',
        prompt: 'a room',
      })
    );
    expect(first.status).toBe(502);
    expect(redirectFetch).toHaveBeenCalledTimes(2);

    const hugeFetch = vi.fn(async (url: string) => {
      if (url.includes('/images/generations')) {
        return new Response(
          JSON.stringify({ data: [{ url: 'http://127.0.0.1:19002/file.png' }] }),
          { status: 200 }
        );
      }
      return new Response(new Uint8Array([1]), {
        status: 200,
        headers: { 'Content-Type': 'image/png', 'Content-Length': String(999 * 1024 * 1024) },
      });
    });
    vi.stubGlobal('fetch', hugeFetch);
    const second = await handleImages(
      post({
        provider: 'local',
        baseUrl: 'http://127.0.0.1:19002',
        model: 'FLUX.2-klein-4B',
        prompt: 'a room',
      })
    );
    expect(second.status).toBe(502);
  });

  it('не пропускает приватный адрес у своего провайдера изображений', async () => {
    const response = await handleImages(
      post({
        provider: 'custom',
        baseUrl: 'http://169.254.169.254',
        model: 'model',
        prompt: 'a room',
      })
    );
    expect(response.status).toBe(400);
  });

  it('возвращает причину недоступного сервера', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      })
    );
    const response = await handleImages(post({ provider: 'local', baseUrl: 'http://127.0.0.1:19002', model: 'FLUX.2-klein-4B', prompt: 'a room' }));
    expect(response.status).toBe(502);
    const data = (await response.json()) as { code?: string };
    expect(data.code).toBe('image-provider-unavailable');
  });
});

describe('handleImageModels', () => {
  it('проксирует список моделей', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ data: [{ id: 'FLUX.2-klein-4B' }] }), { status: 200 })
      )
    );
    const response = await handleImageModels(
      new Request('http://127.0.0.1:32103/api/images/models?provider=local&baseUrl=http://127.0.0.1:19002')
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [{ id: 'FLUX.2-klein-4B' }] });
  });
});
