import { afterEach, describe, expect, it, vi } from 'vitest';
import { mixedContentWarning } from '../localLlm';

/**
 * Панель локальных моделей показывает предупреждение `mixedContentWarning` о
 * mixed content. На HTTP-странице e2e его не получить, поэтому состояние
 * проверяется на helpers: HTTPS-страница + HTTP-сервер вне loopback = блокировка.
 */
describe('mixed content для панели локальных моделей', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('предупреждает только про HTTP-сервер вне localhost на HTTPS-странице', () => {
    vi.stubGlobal('window', { location: { protocol: 'https:' } });
    expect(mixedContentWarning('http://192.168.1.10:11434')).toContain('браузер заблокирует');
    expect(mixedContentWarning('http://localhost:11434')).toBeNull();
    expect(mixedContentWarning('http://127.0.0.1:11434')).toBeNull();
    expect(mixedContentWarning('https://192.168.1.10:11434')).toBeNull();
  });

  it('на HTTP-странице предупреждения нет', () => {
    vi.stubGlobal('window', { location: { protocol: 'http:' } });
    expect(mixedContentWarning('http://192.168.1.10:11434')).toBeNull();
  });
});
