import { describe, it, expect } from 'vitest';
import { externalHttpUrl, isAllowedNavigation } from './navigationGuard';

const ORIGIN = 'http://127.0.0.1:32103';

/** Навигация остаётся внутри точного origin локального сервера. */
describe('isAllowedNavigation', () => {
  it('пропускает тот же origin с путём, запросом и без слеша', () => {
    for (const url of [
      ORIGIN,
      `${ORIGIN}/`,
      `${ORIGIN}/books/1?x=2`,
      `${ORIGIN}#section`,
    ]) {
      expect(isAllowedNavigation(url, ORIGIN), url).toBe(true);
    }
  });

  it('отвергает подмену префикса, другой порт и другую схему', () => {
    for (const url of [
      'http://127.0.0.1:32103.evil.test/',
      'http://127.0.0.1:32104/',
      'http://localhost:32103/',
      'https://127.0.0.1:32103/',
      'http://evil.test/?next=http://127.0.0.1:32103',
    ]) {
      expect(isAllowedNavigation(url, ORIGIN), url).toBe(false);
    }
  });

  it('отвергает не-http(s) и битые адреса', () => {
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', 'about:blank', 'not a url']) {
      expect(isAllowedNavigation(url, ORIGIN), url).toBe(false);
    }
  });
});

describe('externalHttpUrl', () => {
  it('пропускает только http(s) и канонизирует адрес', () => {
    expect(externalHttpUrl('https://github.com/pravinandrey-ui/orihalk_logos')).toBe(
      'https://github.com/pravinandrey-ui/orihalk_logos'
    );
    expect(externalHttpUrl('http://example.com')).toBe('http://example.com/');
    expect(externalHttpUrl('file:///etc/passwd')).toBeNull();
    expect(externalHttpUrl('javascript:alert(1)')).toBeNull();
    expect(externalHttpUrl('not a url')).toBeNull();
  });
});
