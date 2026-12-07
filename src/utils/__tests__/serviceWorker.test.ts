import { describe, expect, it } from 'vitest';
import { buildServiceWorkerSource, collectPrecache } from '../../../vite-plugins/serviceWorker';

/**
 * Генератор `sw.js`.
 *
 * Два свойства, которые нельзя проверять руками (файл существует только после
 * сборки): в precache попадают **все** хешированные ассеты и `index.html`, а
 * ответы сети (`/api/*`, `api.github.com`) не кешируются вовсе. Иначе офлайн
 * покажет вчерашнюю проверку обновлений или чужой ответ провайдера.
 */
describe('serviceWorker', () => {
  const bundleFiles = [
    'index.html',
    'assets/index-a1b2c3.js',
    'assets/index-d4e5f6.css',
    'assets/inter-latin-1234.woff2',
    'assets/logo-5678.svg',
    'assets/index-a1b2c3.js.map',
    'favicon.svg',
    'sw.js',
  ];

  it('precache: index.html и хешированные ассеты бандла', () => {
    const precache = collectPrecache(bundleFiles);
    expect(precache[0]).toBe('/index.html');
    expect(precache).toContain('/assets/index-a1b2c3.js');
    expect(precache).toContain('/assets/index-d4e5f6.css');
    expect(precache).toContain('/assets/inter-latin-1234.woff2');
    expect(precache).toContain('/assets/logo-5678.svg');
  });

  it('precache не тянет карты исходников, сам sw.js и файлы из public/', () => {
    const precache = collectPrecache(bundleFiles);
    expect(precache).not.toContain('/assets/index-a1b2c3.js.map');
    expect(precache).not.toContain('/sw.js');
    expect(precache).not.toContain('/favicon.svg');
  });

  it('в precache нет API: ответы провайдера и проверка обновлений — только сеть', () => {
    const precache = collectPrecache(bundleFiles);
    expect(precache.some(entry => entry.includes('/api/'))).toBe(false);
    expect(precache.some(entry => entry.includes('github'))).toBe(false);
  });

  it('sw.js знает версию сборки и не кеширует сеть', () => {
    const source = buildServiceWorkerSource('0.5.1', ['/index.html']);
    expect(source).toContain('"0.5.1"');
    expect(source).toContain("'orichalc-'");
    expect(source).toContain('api\\.github\\.com');
    expect(source).toContain('skip-waiting');
    expect(source).toContain('caches.delete');
  });

  it('страницы отдаются network-first, ассеты — cache-first', () => {
    const source = buildServiceWorkerSource('0.5.1', ['/index.html']);
    expect(source).toMatch(/request\.mode === 'navigate' \? networkFirst/);
    expect(source).toContain('async function cacheFirst');
  });

  it('установка не отменяется одним недоступным ассетом (не addAll)', () => {
    const source = buildServiceWorkerSource('0.5.1', ['/index.html']);
    expect(source).toContain('Promise.allSettled');
    expect(source).not.toContain('cache.addAll');
  });
});
