/**
 * Локальный сервер нативной оболочки.
 *
 * Electron не должен тащить Vite в релиз: здесь только статика `dist` и тот же
 * `/api/*`, что у dev/preview — `createApiMiddleware` из `vite-plugins/llmProxy`.
 * Второй реализации прокси нет: границы loopback, `PROXY_AUTH_TOKEN` и
 * `ALLOW_SERVER_KEYS` остаются в одном месте.
 *
 * Origin фиксирован портом 32103: IndexedDB/OPFS привязаны к origin, поэтому
 * случайный порт при каждом запуске означал бы потерю книг. Второй экземпляр
 * приложения не поднимает второй сервер — его ловит `requestSingleInstanceLock`.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createApiMiddleware, STATIC_HEADERS } from '../vite-plugins/llmProxy';
import { isAllowedLocalRequest } from '../server/localGuard';
import type { ProxyEnv } from '../server/providers';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

export interface DesktopServer {
  port: number;
  close: () => Promise<void>;
}

export interface StartServerOptions {
  /** Абсолютный путь к каталогу `dist`. */
  root: string;
  /** Фиксированный origin приложения: смена порта меняет хранилище. */
  port?: number;
  host?: string;
}

function safePath(root: string, requestPath: string): string | null {
  const decoded = decodeURIComponent(requestPath.split('?')[0] || '/');
  const normalized = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.resolve(root, `.${path.sep}${normalized}`);
  return filePath === root || filePath.startsWith(`${root}${path.sep}`) ? filePath : null;
}

async function serveStatic(
  root: string,
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.end('Method Not Allowed');
    return;
  }

  for (const [key, value] of Object.entries(STATIC_HEADERS)) res.setHeader(key, value);

  const rawPath = req.url || '/';
  const pathname = decodeURIComponent(rawPath.split('?')[0] || '/');
  let filePath = safePath(root, pathname);
  if (!filePath) {
    res.statusCode = 404;
    res.end('Not Found');
    return;
  }

  let data: Buffer;
  try {
    data = await readFile(filePath);
  } catch {
    // SPA-fallback: маршруты клиента не имеют расширения и отдают index.html.
    if (path.extname(pathname)) {
      res.statusCode = 404;
      res.end('Not Found');
      return;
    }
    filePath = path.join(root, 'index.html');
    try {
      data = await readFile(filePath);
    } catch {
      res.statusCode = 500;
      res.end('index.html не найден: сборка dist отсутствует');
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  res.setHeader('Content-Type', MIME[ext] ?? 'application/octet-stream');
  if (pathname === '/sw.js') {
    res.setHeader('Cache-Control', 'max-age=0, must-revalidate');
    res.setHeader('Service-Worker-Allowed', '/');
  } else if (pathname.startsWith('/assets/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else {
    res.setHeader('Cache-Control', 'no-cache');
  }
  res.statusCode = 200;
  res.setHeader('Content-Length', String(data.byteLength));
  res.end(req.method === 'HEAD' ? undefined : data);
}

/** Поднять локальный сервер на 127.0.0.1. */
export async function startDesktopServer(options: StartServerOptions): Promise<DesktopServer> {
  const root = path.resolve(options.root);
  const port = options.port ?? 32103;
  const host = options.host ?? '127.0.0.1';
  const api = createApiMiddleware(process.env as unknown as ProxyEnv, {
    allowLan: false,
    port,
  });

  const server = createServer((req, res) => {
    // Статика и API — один origin: гейт стоит до обоих путей. Host и Origin
    // сверяются с фиксированным портом, а не только с `Sec-Fetch-Site`.
    if (!isAllowedLocalRequest(req, { port })) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Запрос отклонён: недопустимый Host или Origin.' }));
      return;
    }

    const pathname = (req.url || '/').split('?')[0];
    if (pathname.startsWith('/api/')) {
      api(req, res, () => {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Not found' }));
      });
      return;
    }
    void serveStatic(root, req, res).catch(() => {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.end('Внутренняя ошибка локального сервера');
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  return {
    port,
    close: () =>
      new Promise<void>(resolve => {
        server.close(() => resolve());
      }),
  };
}
