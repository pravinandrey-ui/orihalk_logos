import { describe, it, expect, vi } from 'vitest';
import { fetchLatestRelease, LATEST_RELEASE_URL, releasePageUrl } from '../updates/githubRelease';
import { BRAND } from '../brand';

function releaseResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Ссылка на релиз строится из официального репозитория и тега, не из html_url. */
describe('fetchLatestRelease URL', () => {
  it('игнорирует подменённый html_url', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        releaseResponse({
          tag_name: 'v9.9.9',
          body: 'заметки',
          published_at: '2026-01-01T00:00:00Z',
          html_url: 'https://evil.test/takeover',
        })
      )
    );

    const result = await fetchLatestRelease('0.6.21');
    expect(result.kind).toBe('available');
    if (result.kind === 'available') {
      expect(result.info.url).toBe(`${BRAND.links.releases}/tag/v9.9.9`);
      expect(result.info.url.startsWith('https://github.com/pravinandrey-ui/orihalk_logos/releases/tag/')).toBe(true);
      expect(result.info.url).not.toContain('evil.test');
      expect(result.info.notes).toBe('заметки');
    }
    expect(fetchMockUrl()).toBe(LATEST_RELEASE_URL);
  });

  it('не строит ссылку из вредоносного тега', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => releaseResponse({ tag_name: 'v9.9.9/../../evil', body: 'x' }))
    );
    const result = await fetchLatestRelease('0.6.21');
    expect(result).toEqual({ kind: 'error', code: 'failed' });
  });
});

function fetchMockUrl(): string {
  return String(vi.mocked(globalThis.fetch).mock.calls[0][0]);
}

describe('releasePageUrl', () => {
  it('принимает обычные теги и пре-релизы', () => {
    expect(releasePageUrl('v0.6.22')).toBe(`${BRAND.links.releases}/tag/v0.6.22`);
    expect(releasePageUrl('1.2.0-rc.1')).toBe(`${BRAND.links.releases}/tag/1.2.0-rc.1`);
  });

  it('отвергает пути, схемы и мусор', () => {
    for (const tag of ['../../evil', '//evil.test', 'v1.2.3/..', 'http://evil.test', 'latest', '']) {
      expect(releasePageUrl(tag), tag).toBeNull();
    }
  });
});
