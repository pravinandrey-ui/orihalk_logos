/**
 * HTTP-обработчики прокси.
 *
 * Точки входа edge-функций: LLM (стрим и обычный ответ), список моделей, диагностика хостов и healthcheck.
 */

import type { Provider, ProxyEnv, ProxyLLMRequest } from './types';
import { classifyNetworkError, describeHttpError, fetchUpstream, isRedirect, jsonResponse, resolveHeadersTimeoutMs } from './errors';
import {
  isAuthenticatedProxyRequest,
  proxyAccessGuard,
  resolveApiKey,
} from './security';
import { proxyKeyErrorMessage } from '../../src/data/errorMessages';
import { PROVIDERS, PROVIDER_ENV_KEYS, detectProxyUrl, isCanonicalEndpoint, isProvider, maskProxyCredentials } from './registry';
import { buildModelsRequest, buildUpstreamRequest } from './request';
import { parseNonStream, transformUpstreamStream } from './response';
import { verifyPublicEndpoint } from './ssrf';

/**
 * Имя может резолвиться в приватный IP даже если само оно «публичное»
 * (`localtest.me` → 127.0.0.1). Проверяем адреса **после** резолва, до запроса.
 * Канонические хосты провайдеров заданы кодом и отдельно не резолвятся;
 * `ALLOW_PRIVATE_ENDPOINTS=true` — осознанный opt-in для локальных моделей.
 */
async function rejectUnsafeEndpoint(
  provider: Provider,
  customEndpoint: string,
  allowPrivate: boolean
): Promise<Response | null> {
  if (!customEndpoint || allowPrivate || isCanonicalEndpoint(provider, customEndpoint)) return null;
  const verdict = await verifyPublicEndpoint(customEndpoint);
  if (verdict.ok) return null;
  return jsonResponse(
    {
      error: 'Кастомный endpoint указывает на приватный или недоступный адрес.',
      code: 'unsafe-endpoint',
    },
    403
  );
}

export async function handleLLM(req: Request, env: ProxyEnv): Promise<Response> {
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);
  const denied = proxyAccessGuard(req, env);
  if (denied) return denied;

  let body: ProxyLLMRequest;
  try {
    body = (await req.json()) as ProxyLLMRequest;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const provider = body.provider;
  if (!isProvider(provider)) {
    return jsonResponse({ error: `Unknown provider: ${String(provider)}` }, 400);
  }

  // Серверный ключ — только по токену оператора (`ALLOW_SERVER_KEYS` +
  // `PROXY_AUTH_TOKEN`), иначе прокси работает лишь с ключом вызывающего.
  const authenticated = isAuthenticatedProxyRequest(req, env);
  const { key: apiKey, source, rejected } = resolveApiKey(
    provider,
    env,
    req.headers.get('x-provider-key'),
    authenticated
  );
  if (rejected === 'format') {
    // Ключ прислали, но он не прошёл проверку формата: «ключ не настроен»
    // отправило бы автора искать несуществующую проблему.
    return jsonResponse({ error: proxyKeyErrorMessage('invalid-key-format'), code: 'invalid-key-format' }, 400);
  }
  if (!apiKey) {
    return jsonResponse({ error: `Не настроен API-ключ для провайдера ${provider}`, code: 'missing-key' }, 400);
  }

  // Серверный ключ никогда не уходит на клиентский endpoint: с ним разрешён
  // только официальный хост провайдера.
  const customEndpoint = (body.customEndpoint || '').trim();
  if (source === 'server' && customEndpoint && !isCanonicalEndpoint(provider, customEndpoint)) {
    return jsonResponse(
      { error: 'С серверным ключом кастомный endpoint запрещён. Передайте свой ключ (x-provider-key).' },
      403
    );
  }

  const allowPrivate = env.ALLOW_PRIVATE_ENDPOINTS === 'true';
  const unsafe = await rejectUnsafeEndpoint(provider, customEndpoint, allowPrivate);
  if (unsafe) return unsafe;

  const stream = !!body.stream;
  const upstreamReq = buildUpstreamRequest(provider, body, apiKey, stream, {
    allowPrivate,
    allowCustomEndpoint: source === 'client',
  });

  const outcome = await fetchUpstream(
    provider,
    upstreamReq.url,
    {
      method: 'POST',
      headers: upstreamReq.headers,
      body: upstreamReq.body,
    },
    { headersTimeoutMs: resolveHeadersTimeoutMs(env) }
  );
  if (!outcome.ok) return outcome.response;
  const upstream = outcome.response;

  if (isRedirect(upstream)) {
    return jsonResponse({ error: `Провайдер ${provider} ответил редиректом; запрос не выполнен.` }, 502);
  }

  if (!upstream.ok) {
    const errText = await upstream.text().catch(() => '');
    const described = describeHttpError(provider, upstream.status, errText);
    return jsonResponse({ error: described.error, code: described.code }, upstream.status);
  }

  if (stream && upstream.body && !upstream.headers.get('content-type')?.includes('application/json')) {
    return new Response(transformUpstreamStream(provider, upstream.body), {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  }

  let data: unknown;
  try {
    data = await upstream.json();
  } catch {
    return jsonResponse({ error: `Некорректный ответ от ${provider}` }, 502);
  }

  return jsonResponse(parseNonStream(provider, data), 200);
}

export async function handleModels(req: Request, env: ProxyEnv): Promise<Response> {
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);
  const denied = proxyAccessGuard(req, env);
  if (denied) return denied;

  let body: { provider?: string; customEndpoint?: string };
  try {
    body = (await req.json()) as { provider?: string; customEndpoint?: string };
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const provider = body.provider;
  if (!isProvider(provider)) {
    return jsonResponse({ error: `Unknown provider: ${String(provider)}` }, 400);
  }

  const authenticated = isAuthenticatedProxyRequest(req, env);
  const { key: apiKey, source, rejected } = resolveApiKey(
    provider,
    env,
    req.headers.get('x-provider-key'),
    authenticated
  );
  if (rejected === 'format') {
    // Список моделей — первое место, где видно проблему с ключом: показываем ту
    // же причину, что и при вызове модели, чтобы автор не искал её дважды.
    return jsonResponse({ error: proxyKeyErrorMessage('invalid-key-format'), code: 'invalid-key-format' }, 400);
  }

  const customEndpoint = (body.customEndpoint || '').trim();
  if (source === 'server' && customEndpoint && !isCanonicalEndpoint(provider, customEndpoint)) {
    return jsonResponse(
      { error: 'С серверным ключом кастомный endpoint запрещён. Передайте свой ключ (x-provider-key).' },
      403
    );
  }

  const allowPrivate = env.ALLOW_PRIVATE_ENDPOINTS === 'true';
  const unsafe = await rejectUnsafeEndpoint(provider, customEndpoint, allowPrivate);
  if (unsafe) return unsafe;

  const { url, headers } = buildModelsRequest(provider, apiKey, body.customEndpoint, {
    allowPrivate,
    allowCustomEndpoint: source === 'client',
  });

  const outcome = await fetchUpstream(
    provider,
    url,
    { method: 'GET', headers },
    { headersTimeoutMs: resolveHeadersTimeoutMs(env) }
  );
  if (!outcome.ok) return outcome.response;

  const res = outcome.response;
  const text = await res.text().catch(() => '');
  if (isRedirect(res)) {
    return jsonResponse(
      { error: `Провайдер ${provider} ответил редиректом; запрос не выполнен.`, code: 'upstream' },
      502
    );
  }
  if (!res.ok) {
    const described = describeHttpError(provider, res.status, text);
    return jsonResponse({ error: described.error, code: described.code }, res.status);
  }
  try {
    return jsonResponse(JSON.parse(text), 200);
  } catch {
    return jsonResponse({ error: `Некорректный JSON от ${provider}`, code: 'upstream' }, 502);
  }
}

/* ------------------------------------------------------------------ */
/* Диагностика подключения                                             */
/* ------------------------------------------------------------------ */

export interface HostProbe {
  ok: boolean;
  status?: number;
  code?: string;
  hint?: string;
}

/**
 * Клиенту — только агрегаты: «есть ли серверные ключи» и «есть ли исходящий
 * доступ». Карта «какой провайдер настроен» и имена пробных хостов были готовой
 * разведкой для злоупотребления прокси, поэтому наружу не уходят.
 */
export interface DiagnosticsReport {
  proxy: boolean;
  outbound: boolean;
  proxyUrl: string | null;
  hasServerKeys: boolean;
  likelyCause: string;
}

export const DIAGNOSE_HOSTS: Array<{ label: string; url: string }> = [
  { label: 'openrouter.ai', url: 'https://openrouter.ai/api/v1/models' },
  { label: 'opencode.ai', url: 'https://opencode.ai/inference/go/v1/models' },
  { label: 'api.openai.com', url: 'https://api.openai.com/v1/models' },
  { label: 'api.deepseek.com', url: 'https://api.deepseek.com/' },
  { label: 'api.anthropic.com', url: 'https://api.anthropic.com/v1/models' },
  { label: 'generativelanguage.googleapis.com', url: 'https://generativelanguage.googleapis.com/' },
];

export async function probeHost(url: string): Promise<HostProbe> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal });
    // Любой HTTP-ответ (даже 401/403) означает, что исходящий доступ есть.
    return { ok: true, status: res.status };
  } catch (error) {
    const info = classifyNetworkError(error);
    return { ok: false, code: info.code, hint: info.hint };
  } finally {
    clearTimeout(timer);
  }
}

export async function handleDiagnose(req: Request, env: ProxyEnv): Promise<Response> {
  if (req.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405, { Allow: 'GET' });
  }
  const denied = proxyAccessGuard(req, env);
  if (denied) return denied;
  // Диагностика — операторский инструмент, а не публичный: origin-гейт
  // подделывается не-браузерным клиентом, поэтому здесь требуется токен.
  if (!isAuthenticatedProxyRequest(req, env)) {
    return jsonResponse({ error: 'Запрос отклонён: нужен токен оператора.' }, 403);
  }

  const proxyUrl = detectProxyUrl(env);
  const safeProxyUrl = maskProxyCredentials(proxyUrl);
  const hasServerKeys = PROVIDERS.some(p => !!(env[PROVIDER_ENV_KEYS[p]] || '').trim());

  const probes = await Promise.all(DIAGNOSE_HOSTS.map(host => probeHost(host.url)));
  const outbound = probes.some(result => result.ok);

  const likelyCause = outbound
    ? 'Исходящие запросы из серверного окружения работают нормально.'
    : proxyUrl
    ? `Серверное окружение не может выйти в интернет через прокси ${safeProxyUrl}. Проверьте корректность адреса прокси.`
    : 'Серверное окружение не может выйти в интернет. Включите режим «Только браузер» или задайте HTTPS_PROXY.';

  const report: DiagnosticsReport = {
    proxy: true,
    outbound,
    proxyUrl: safeProxyUrl,
    hasServerKeys,
    likelyCause,
  };
  return jsonResponse(report, 200);
}

export function handleHealth(env: ProxyEnv): Response {
  // Минимальный ответ: клиенту достаточно факта доступности прокси. Карта
  // настроенных серверных ключей и хост прокси больше не раскрываются.
  void env;
  return jsonResponse({ ok: true }, 200);
}
