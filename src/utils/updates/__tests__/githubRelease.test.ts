import { describe, expect, it, vi } from 'vitest';
import { BRAND } from '../../brand';
import { fetchLatestRelease, LATEST_RELEASE_URL } from '../githubRelease';

/**
 * Проверка релиза через GitHub API.
 *
 * Главное свойство: **никогда не бросает**. Фоновая проверка идёт без участия
 * автора, и исключение отсюда означало бы тост поверх рукописи или молчаливую
 * потерю следа. Поэтому каждый сбой — размеченный результат.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function release(overrides: Record<string, unknown> = {}) {
  return {
    tag_name: 'v0.6.0',
    body: 'Что нового',
    html_url: `${BRAND.links.releases}/tag/v0.6.0`,
    published_at: '2026-11-20T09:00:00Z',
    ...overrides,
  };
}

describe('fetchLatestRelease', () => {
  it('отдаёт доступную версию без префикса `v`', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(release()));
    const result = await fetchLatestRelease('0.5.1', { fetchImpl: fetchImpl as unknown as typeof fetch });

    expect(result.kind).toBe('available');
    if (result.kind !== 'available') return;
    expect(result.info.version).toBe('0.6.0');
    expect(result.info.notes).toBe('Что нового');
    expect(result.info.channel).toBe('web');
    expect(fetchImpl).toHaveBeenCalledWith(LATEST_RELEASE_URL, expect.objectContaining({ method: 'GET' }));
  });

  it('адрес запроса — публичный репозиторий, а не старый владелец', () => {
    // Литерал здесь намеренно: проверка должна упасть, если путь «поедет» вслед
    // за опечаткой в BRAND, и напомнить, что обновления ходят на один адрес.
    expect(LATEST_RELEASE_URL).toBe(
      'https://api.github.com/repos/pravinandrey-ui/orihalk_logos/releases/latest'
    );
  });

  it('равная версия — «актуально», а не обновление', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(release({ tag_name: 'v0.5.1' })));
    const result = await fetchLatestRelease('0.5.1', { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(result).toEqual({ kind: 'current', info: null });
  });

  it('404 — релизов ещё нет, это не ошибка', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ message: 'Not Found' }, 404));
    const result = await fetchLatestRelease('0.5.1', { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(result).toEqual({ kind: 'current', info: null });
  });

  it('403/429 — исчерпан лимит запросов', async () => {
    for (const status of [403, 429]) {
      const fetchImpl = vi.fn(async () => jsonResponse({ message: 'rate limit' }, status));
      const result = await fetchLatestRelease('0.5.1', {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      expect(result).toEqual({ kind: 'error', code: 'rate-limit' });
    }
  });

  it('битый JSON и неожиданный ответ — ошибка без исключения', async () => {
    const broken = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected token');
      },
    })) as unknown as typeof fetch;
    expect(await fetchLatestRelease('0.5.1', { fetchImpl: broken })).toEqual({
      kind: 'error',
      code: 'failed',
    });

    const unexpected = vi.fn(async () => jsonResponse({ tag_name: '' }));
    expect(
      await fetchLatestRelease('0.5.1', { fetchImpl: unexpected as unknown as typeof fetch })
    ).toEqual({ kind: 'error', code: 'failed' });
  });

  it('сеть и таймаут — код `network`', async () => {
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await fetchLatestRelease('0.5.1', { fetchImpl: offline as unknown as typeof fetch })).toEqual({
      kind: 'error',
      code: 'network',
    });

    const aborted = vi.fn(async () => {
      throw new DOMException('The operation was aborted.', 'AbortError');
    });
    expect(await fetchLatestRelease('0.5.1', { fetchImpl: aborted as unknown as typeof fetch })).toEqual({
      kind: 'error',
      code: 'network',
    });
  });

  it('без `fetch` в окружении отвечает ошибкой, а не падает', async () => {
    vi.stubGlobal('fetch', undefined);
    try {
      expect(await fetchLatestRelease('0.5.1')).toEqual({ kind: 'error', code: 'network' });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
