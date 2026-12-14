import type { Plugin } from 'vite';
import type { Connect, PreviewServer, ViteDevServer } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isAllowedLocalRequest } from '../server/localGuard';
import {
  handleLLM,
  handleModels,
  handleHealth,
  handleDiagnose,
  detectProxyUrl,
  ProxyEnv,
} from '../server/providers';
import { handleImages, handleImageModels } from '../server/images';

const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-length']);

/**
 * CSP и заголовки — зеркало `vercel.json`: политика одна на хостинг и на
 * локальный запуск, иначе «в продакшене так, а локально иначе» проверялось бы
 * опытом. Значения те же, строка в одном месте — здесь.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: http://localhost:* http://127.0.0.1:*",
  "worker-src 'self' blob:",
  "frame-ancestors 'self'",
  "form-action 'self'",
  "manifest-src 'self'",
].join('; ');

/** Заголовки статики: те же, что отдаёт `vercel.json` на каждый ответ. */
export const STATIC_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'X-Frame-Options': 'SAMEORIGIN',
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
};

/** Предел тела `/api/llm` и `/api/models`: 16 МиБ, дальше ответ 413. */
export const MAX_REQUEST_BODY_BYTES = 16 * 1024 * 1024;

/** Превышение лимита тела: отдельный тип, чтобы middleware вернул 413, а не 500. */
export class RequestBodyTooLargeError extends Error {
  constructor() {
    super('Request body exceeds the 16 MiB limit');
    this.name = 'RequestBodyTooLargeError';
  }
}

/**
 * Читает тело, считая **фактически прочитанные** байты: `Content-Length` может
 * отсутствовать или лгать, поэтому одного заголовка недостаточно. При превышении
 * перестаём слушать поток (иначе память растёт до конца transfer) и отклоняем.
 */
export function readBodyWithLimit(
  req: IncomingMessage,
  maxBytes = MAX_REQUEST_BODY_BYTES
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const declared = req.headers['content-length'];
    const declaredBytes = typeof declared === 'string' ? Number(declared) : NaN;
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      req.pause?.();
      reject(new RequestBodyTooLargeError());
      return;
    }

    const chunks: Buffer[] = [];
    let received = 0;
    const cleanup = () => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onAborted);
    };
    const onData = (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      received += buffer.byteLength;
      if (received > maxBytes) {
        cleanup();
        req.pause?.();
        reject(new RequestBodyTooLargeError());
        return;
      }
      chunks.push(buffer);
    };
    const onEnd = () => {
      cleanup();
      resolve(new Uint8Array(Buffer.concat(chunks)));
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onAborted = () => {
      cleanup();
      reject(new Error('Request aborted'));
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}

/**
 * Запрос Node → `Request`. Хост берётся у самого запроса, без литерала порта:
 * dev-сервер, `vite preview` и лаунчер слушают разные порты, и «зашитый 8080»
 * делал `Origin`/`Host` в обработчиках не тем, что пришёл на самом деле.
 */
async function toWebRequest(req: IncomingMessage, body?: Uint8Array): Promise<Request> {
  const host = req.headers.host || 'localhost';
  const url = `http://${host}${req.url || '/'}`;

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) value.forEach(v => headers.append(key, v));
    else if (value != null) headers.set(key, String(value));
  }

  return new Request(url, {
    method: req.method,
    headers,
    // Node `Request` принимает `Uint8Array`; DOM-тип `BodyInit` этого не знает
    // (tsconfig.node подключает DOM ради `fetch`/`Request` из Electron).
    body: body && body.length > 0 ? (body as unknown as BodyInit) : undefined,
  });
}

async function pipeResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    if (HOP_BY_HOP.has(key.toLowerCase())) return;
    try {
      res.setHeader(key, value);
    } catch {
      /* ignore invalid header */
    }
  });

  const flush = (res as ServerResponse & { flushHeaders?: () => void }).flushHeaders;
  if (typeof flush === 'function') flush.call(res);

  if (!response.body) {
    res.end();
    return;
  }

  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    res.write(Buffer.from(value));
  }
  res.end();
}

/**
 * Если в окружении задан исходящий HTTP-прокси, ставим глобальный
 * undici-диспетчер. Node undici НЕ читает HTTPS_PROXY автоматически —
 * без этого запросы из dev-сервера в закрытом окружении падают с
 * «fetch failed».
 */
/** Прячет логин/пароль прокси в логах: `http://user:pass@host` → `http://host`. */
export function maskProxyCredentials(url: string): string {
  return url.replace(/\/\/[^/@]*@/, '//');
}

/** Минимальная поверхность `undici`, которую использует прокси (набор классов зависит от версии). */
interface UndiciProxyModule {
  setGlobalDispatcher: (dispatcher: unknown) => void;
  ProxyAgent?: new (url: string) => unknown;
  EnvHttpProxyAgent?: new () => unknown;
}

async function setupOutboundProxy(env: ProxyEnv): Promise<void> {
  const proxyUrl = detectProxyUrl(env);
  if (!proxyUrl) return;

  try {
    // Динамический импорт с переменным спецификатором: пакет нужен только
    // для dev/Node, Edge-функции его не подтягивают.
    const specifier = 'undici';
    const undici = (await import(/* @vite-ignore */ specifier)) as UndiciProxyModule;
    const { setGlobalDispatcher, ProxyAgent, EnvHttpProxyAgent } = undici;
    const explicit = env.LLM_PROXY_URL;

    if (explicit && typeof ProxyAgent === 'function') {
      setGlobalDispatcher(new ProxyAgent(explicit));
      console.log(`[llm-proxy] Исходящий прокси включён (ProxyAgent): ${maskProxyCredentials(explicit)}`);
    } else if (typeof EnvHttpProxyAgent === 'function') {
      setGlobalDispatcher(new EnvHttpProxyAgent());
      console.log('[llm-proxy] Исходящий прокси включён (EnvHttpProxyAgent: HTTPS_PROXY/HTTP_PROXY/ALL_PROXY)');
    } else if (typeof ProxyAgent === 'function') {
      setGlobalDispatcher(new ProxyAgent(proxyUrl));
      console.log(`[llm-proxy] Исходящий прокси включён (ProxyAgent): ${maskProxyCredentials(proxyUrl)}`);
    }
  } catch (e) {
    console.warn(
      '[llm-proxy] Не удалось инициализировать исходящий прокси (undici недоступен). ' +
        'Установите undici или используйте режим «Только браузер».',
      e
    );
  }
}

/**
 * Пир пришёл с этой же машины? Адрес берётся у сокета, а не из заголовков:
 * `x-forwarded-for`/`Origin` подставляет сам клиент, `remoteAddress` — ядро.
 */
export function isLoopbackPeer(req: IncomingMessage): boolean {
  const raw = req.socket.remoteAddress || '';
  const address = raw.startsWith('::ffff:') ? raw.slice('::ffff:'.length) : raw;
  return address === '::1' || address === '::' || /^127\./.test(address);
}

/**
 * Тело middleware `/api/*` — **одна** реализация на dev-сервер и на локальный
 * запуск (`vite preview`). Второй сервер на `.mjs` означал бы вторую реализацию
 * `/api`, то есть нарушение правила «один шов»: границы (`isLoopbackPeer`,
 * `PROXY_AUTH_TOKEN`, `ALLOW_SERVER_KEYS`) жили бы в двух местах и разъехались.
 */
export function createApiMiddleware(
  env: ProxyEnv,
  options: { allowLan?: boolean; port?: number }
): Connect.NextHandleFunction {
  return (req, res, next) => {
    const pathname = (req.url || '').split('?')[0];
    if (!pathname.startsWith('/api/')) {
      next();
      return;
    }

    const reject = (status: number, message: string) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      const body = JSON.stringify({ error: message });
      // Тело могло не дочитаться: закрываем соединение уже после того, как ответ
      // записан, иначе клиент получит reset вместо 413/403. `writableEnded`
      // ставится сразу в `res.end()`, поэтому ждём именно callback записи.
      const destroy = typeof req.destroy === 'function' ? () => req.destroy() : undefined;
      if (destroy) res.end(body, destroy);
      else res.end(body);
    };

    if (
      (!options.allowLan && !isLoopbackPeer(req)) ||
      !isAllowedLocalRequest(req, { allowLan: options.allowLan, port: options.port })
    ) {
      reject(403, 'Запрос отклонён: /api/* доступен только с этой машины.');
      return;
    }

    void (async () => {
      try {
        if (pathname === '/api/health') {
          await pipeResponse(res, handleHealth(env));
          return;
        }

        if (pathname === '/api/diagnose') {
          const webReq = await toWebRequest(req);
          await pipeResponse(res, await handleDiagnose(webReq, env));
          return;
        }

        if (pathname === '/api/images') {
          const body = await readBodyWithLimit(req);
          const webReq = await toWebRequest(req, body);
          await pipeResponse(res, await handleImages(webReq));
          return;
        }

        if (pathname === '/api/images/models') {
          const webReq = await toWebRequest(req);
          await pipeResponse(res, await handleImageModels(webReq));
          return;
        }

        if (pathname === '/api/llm' || pathname === '/api/models') {
          const body = await readBodyWithLimit(req);
          const webReq = await toWebRequest(req, body);
          const response =
            pathname === '/api/llm'
              ? await handleLLM(webReq, env)
              : await handleModels(webReq, env);
          await pipeResponse(res, response);
          return;
        }

        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Not found' }));
      } catch (e) {
        if (e instanceof RequestBodyTooLargeError) {
          reject(413, 'Тело запроса слишком большое (максимум 16 МиБ).');
          return;
        }
        // Текст исключения остаётся в терминале разработчика: наружу уходит
        // общий ответ, иначе внутренние детали (пути, стек, конфигурация)
        // становятся частью ответа прокси.
        console.error('[llm-proxy] Необработанный сбой обработчика:', e);
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Внутренняя ошибка прокси' }));
      }
    })();
  };
}

/**
 * Локальный запуск (`vite preview`): CSP и `Cache-Control` для `sw.js` из
 * `vercel.json` плюс тот же `/api/*`. Без этого локальная сборка вела бы себя
 * иначе, чем развёрнутая: service worker висел бы в кеше, а политика безопасности
 * проверялась бы только на хостинге.
 */
function installPreviewHeaders(server: PreviewServer): void {
  server.middlewares.use((req, res, next) => {
    for (const [key, value] of Object.entries(STATIC_HEADERS)) {
      res.setHeader(key, value);
    }
    const pathname = (req.url || '').split('?')[0];
    if (pathname === '/sw.js') {
      // Обновление установленного приложения — это свежий `sw.js`: кеш браузера
      // не имеет права отдать вчерашний.
      res.setHeader('Cache-Control', 'max-age=0, must-revalidate');
      res.setHeader('Service-Worker-Allowed', '/');
    }
    next();
  });
}

/**
 * Dev- и preview-эквивалент Vercel Edge-функций /api/llm, /api/models,
 * /api/health, /api/diagnose. Обеспечивает паритет между локальной разработкой,
 * локальным запуском и продакшеном.
 *
 * `/api/*` поднимает серверные ключи из `.env`, поэтому по умолчанию он закрыт
 * для всего, кроме этой машины: dev-сервер слушает все интерфейсы (иначе
 * предпросмотр по `localhost` не работает), но сосед по сети получает `403`.
 * `allowLan` — осознанный `DEV_LAN=true`.
 */
export function llmProxy(env: ProxyEnv, options: { allowLan?: boolean } = {}): Plugin {
  return {
    name: 'orichalc-logos-llm-proxy',
    configureServer(server: ViteDevServer) {
      void setupOutboundProxy(env);
      server.middlewares.use(createApiMiddleware(env, options));
    },
    configurePreviewServer(server: PreviewServer) {
      void setupOutboundProxy(env);
      installPreviewHeaders(server);
      server.middlewares.use(createApiMiddleware(env, options));
    },
  };
}
