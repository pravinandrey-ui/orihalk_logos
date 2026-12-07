import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/**
 * Генератор service worker'а: установка как приложение и офлайн-старт.
 *
 * Почему свой плагин, а не `vite-plugin-pwa`/workbox: проект запрещает второй
 * путь и не любит лишние зависимости — workbox притащил бы десяток пакетов в
 * `THIRD_PARTY_NOTICES.md`. Здесь ~80 строк: precache хешированных ассетов,
 * network-first для навигаций, cache-first для ассетов и **никогда** не кешируем
 * `/api/*`, `/models/*` и `api.github.com` (это ответы провайдера и проверка
 * обновлений — им нельзя отдавать вчерашний ответ).
 *
 * Файл генерируется в `generateBundle`, а не лежит в `public/`: только здесь
 * известны имена хешированных ассетов и версия сборки. Имя — ровно `sw.js` в
 * корне: `vercel.json` отдаёт его с `Cache-Control: max-age=0`, иначе новая
 * версия не доедет до браузера.
 *
 * Версию берём из `package.json` (он же равен `APP_VERSION` — это держит тест
 * `data/__tests__/appReleases.test.ts`): одно значение, а не второе.
 */

/** Что попадает в precache по расширению: код, стили, шрифты, картинки. */
const PRECACHE_EXTENSIONS = /\.(?:js|css|woff2?|png|svg|webp|ico)$/;

export interface ServiceWorkerOptions {
  /** Путь к `package.json` — источник версии кэша. */
  packageJsonPath?: string;
}

/** Собирает исходник `sw.js`: версия кэша + список precache. */
export function buildServiceWorkerSource(version: string, precache: string[]): string {
  return `/* Сгенерировано vite-plugins/serviceWorker.ts — руками не править. */
const VERSION = ${JSON.stringify(version)};
const CACHE = 'orichalc-' + VERSION;
const PRECACHE = ${JSON.stringify(precache, null, 2)};
/* Сеть не кешируем: ответы провайдера и проверка обновлений должны быть свежими. */
const NETWORK_ONLY = [/^\\/api\\//, /^\\/models\\//, /^https:\\/\\/api\\.github\\.com\\//];

self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      /* Не addAll: один недоступный ассет из ~90 не должен отменять установку
         всего service worker'а. Кэшируем по одному и ждём всех; неудачные
         записи просто не попадут в кэш и будут взяты из сети. */
      await Promise.allSettled(
        PRECACHE.map(url => cache.add(new Request(url, { cache: 'reload' })))
      );
    })()
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)));
      await self.clients.claim();
    })()
  );
});

/* Страница сама решает, когда применить новую версию: ждём сообщения. */
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'skip-waiting') self.skipWaiting();
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) await cache.put('/index.html', response.clone());
    return response;
  } catch {
    const cached = await cache.match('/index.html');
    return cached || Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic') {
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (NETWORK_ONLY.some(pattern => pattern.test(url.pathname))) return;

  event.respondWith(request.mode === 'navigate' ? networkFirst(request) : cacheFirst(request));
});
`;
}

/** Какие файлы бандла входят в precache. */
export function collectPrecache(bundleFiles: string[]): string[] {
  const assets = bundleFiles
    .filter(file => file.startsWith('assets/') && PRECACHE_EXTENSIONS.test(file))
    .sort()
    .map(file => `/${file}`);
  return ['/index.html', ...assets];
}

export function serviceWorker(options: ServiceWorkerOptions = {}): Plugin {
  const packageJsonPath = options.packageJsonPath ?? path.resolve(process.cwd(), 'package.json');
  return {
    name: 'orichalc-service-worker',
    apply: 'build',
    generateBundle(_outputOptions, bundle) {
      const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version?: string };
      const version = pkg.version ?? '0.0.0';
      const precache = collectPrecache(Object.keys(bundle));
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: buildServiceWorkerSource(version, precache),
      });
    },
  };
}
