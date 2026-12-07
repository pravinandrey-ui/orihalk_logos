/**
 * Сетевые ошибки и HTTP-ответы прокси.
 *
 * Единый словарь сбоев: классификация сетевых ошибок, читаемые тексты для HTTP-статусов, безопасный `fetchUpstream` без редиректов и утечки адресов и JSON-ответы прокси.
 */

import type { Provider, ProxyEnv } from './types';

export function jsonResponse(payload: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...(extraHeaders || {}) },
  });
}

/* ------------------------------------------------------------------ */
/* Классификация сетевых ошибок (undici / Edge runtime)                */
/* ------------------------------------------------------------------ */

export type NetworkErrorCode =
  | 'dns'
  | 'refused'
  | 'timeout'
  | 'tls'
  | 'proxy'
  | 'network'
  | 'auth'
  | 'rate_limit'
  | 'upstream';

export interface NetworkErrorInfo {
  code: NetworkErrorCode;
  hint: string;
  retryable: boolean;
}

/**
 * Собирает все строковые признаки ошибки, включая вложенные `cause`
 * и `AggregateError.errors`, чтобы достать настоящую причину из
 * «непрозрачного» `fetch failed`.
 */
export function collectErrorStrings(error: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<unknown>();
  const visit = (err: unknown) => {
    if (err == null || seen.has(err)) return;
    seen.add(err);
    if (typeof err === 'string') {
      out.push(err);
      return;
    }
    if (typeof err !== 'object') {
      out.push(String(err));
      return;
    }
    const obj = err as {
      name?: unknown;
      message?: unknown;
      code?: unknown;
      cause?: unknown;
      errors?: unknown;
    };
    if (typeof obj.name === 'string') out.push(obj.name);
    if (typeof obj.message === 'string') out.push(obj.message);
    if (typeof obj.code === 'string') out.push(obj.code);
    if (obj.cause) visit(obj.cause);
    if (Array.isArray(obj.errors)) obj.errors.forEach(visit);
  };
  visit(error);
  return out;
}

/**
 * Разбирает ошибку апстрим-fetch в машинный код + человеческую подсказку.
 * Работает и в Edge, и в Node (undici), раскрывая `e.cause`.
 */
export function classifyNetworkError(error: unknown): NetworkErrorInfo {
  const haystack = collectErrorStrings(error).join(' | ').toUpperCase();

  if (/ENOTFOUND|EAI_AGAIN|ERR_NAME_NOT_RESOLVED|GETADDRINFO|DNS/.test(haystack)) {
    return {
      code: 'dns',
      hint: 'Не удалось разрешить DNS-имя провайдера. Проверьте доступ в интернет у серверного окружения или задайте HTTPS_PROXY.',
      retryable: true,
    };
  }
  if (/ECONNREFUSED|ERR_CONNECTION_REFUSED/.test(haystack)) {
    return {
      code: 'refused',
      hint: 'Соединение с провайдером отклонено (ECONNREFUSED). Возможно, требуется исходящий HTTP-прокси (HTTPS_PROXY).',
      retryable: true,
    };
  }
  if (/UND_ERR_CONNECT_TIMEOUT|ETIMEDOUT|ERR_CONNECTION_TIMED_OUT|ERR_TIMED_OUT|TIMEOUT/.test(haystack)) {
    return {
      code: 'timeout',
      hint: 'Превышено время ожидания подключения к провайдеру. Сеть серверного окружения недоступна или перегружена.',
      retryable: true,
    };
  }
  if (/CERT_|UNABLE_TO_VERIFY|SELF_SIGNED|ERR_CERT|ERR_SSL/.test(haystack)) {
    return {
      code: 'tls',
      hint: 'Ошибка TLS-сертификата при подключении. Проверьте корпоративный прокси или задайте NODE_EXTRA_CA_CERTS.',
      retryable: false,
    };
  }
  if (/PROXY|ERR_PROXY|ERR_TUNNEL|ECONNRESET|EPROTO/.test(haystack)) {
    return {
      code: 'proxy',
      hint: 'Ошибка исходящего HTTP-прокси (HTTPS_PROXY/ALL_PROXY). Проверьте адрес и доступность прокси.',
      retryable: true,
    };
  }
  return {
    code: 'network',
    hint: 'У серверного окружения нет доступа в интернет. Попробуйте режим подключения «Только браузер» или задайте HTTPS_PROXY.',
    retryable: true,
  };
}

export function describeNetworkError(provider: Provider, info: NetworkErrorInfo): string {
  return `Прокси не смог связаться с ${provider} (${info.code}). ${info.hint}`;
}

export function networkErrorResponse(provider: Provider, error: unknown): Response {
  const info = classifyNetworkError(error);
  console.error(
    `[llm-proxy] ${provider}: network error -> ${info.code}: ${collectErrorStrings(error).join(' | ')}`
  );
  return jsonResponse(
    { error: describeNetworkError(provider, info), code: info.code, hint: info.hint, retryable: info.retryable },
    502
  );
}

export function extractUpstreamMessage(errText: string): string {
  if (!errText) return '';
  try {
    const parsed = JSON.parse(errText);
    const e = parsed?.error;
    if (typeof e === 'string') return e;
    if (e?.message) return String(e.message);
  } catch {
    /* not JSON */
  }
  return errText.slice(0, 400);
}

/** Дружелюбное описание HTTP-ошибки апстрима (401/403/429/прочее). */
export function describeHttpError(
  provider: Provider,
  status: number,
  errText: string
): { error: string; code: NetworkErrorCode } {
  const raw = extractUpstreamMessage(errText);
  if (status === 401 || status === 403) {
    return {
      error: `Неверный или недействительный API-ключ ${provider} (HTTP ${status}). Проверьте ключ в настройках.`,
      code: 'auth',
    };
  }
  if (status === 429) {
    return {
      error: `${provider} ограничил частоту запросов (HTTP 429). Повторите попытку позже.`,
      code: 'rate_limit',
    };
  }
  return {
    error: `${provider} HTTP ${status}${raw ? `: ${raw}` : ''}`,
    code: 'upstream',
  };
}

export type UpstreamOutcome = { ok: true; response: Response } | { ok: false; response: Response };

/* ------------------------------------------------------------------ */
/* Ожидание заголовков ответа                                          */
/* ------------------------------------------------------------------ */

/**
 * Сколько ждём заголовки апстрима, прежде чем считать провайдера недоступным.
 *
 * Ограничение касается **только фазы получения заголовков**: тело ответа
 * (длинный SSE-стрим генерации) таймером не ограничено — иначе прогон обрывался
 * бы на середине главы.
 */
export const DEFAULT_HEADERS_TIMEOUT_MS = 60_000;
export const MIN_HEADERS_TIMEOUT_MS = 5_000;
export const MAX_HEADERS_TIMEOUT_MS = 120_000;

/** Разбирает `UPSTREAM_HEADERS_TIMEOUT_MS`, удерживая значение в разумном коридоре. */
export function resolveHeadersTimeoutMs(env?: ProxyEnv): number {
  const raw = (env?.UPSTREAM_HEADERS_TIMEOUT_MS || '').trim();
  const parsed = Number(raw);
  if (!raw || !Number.isFinite(parsed) || parsed <= 0) return DEFAULT_HEADERS_TIMEOUT_MS;
  return Math.min(MAX_HEADERS_TIMEOUT_MS, Math.max(MIN_HEADERS_TIMEOUT_MS, Math.round(parsed)));
}

/** Прерван ли запрос нашим таймером заголовков (в Edge — `TimeoutError`). */
export function isAbortError(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name;
  return name === 'AbortError' || name === 'TimeoutError';
}

/** Ответ прокси, когда заголовки не пришли за отведённое время. */
export function headersTimeoutResponse(provider: Provider, timeoutMs: number): Response {
  const seconds = Math.max(1, Math.round(timeoutMs / 1000));
  console.error(`[llm-proxy] ${provider}: headers timeout after ${seconds}s`);
  return jsonResponse(
    {
      error: `Провайдер ${provider} не ответил за ${seconds} с. Повторите попытку позже.`,
      code: 'timeout',
      hint: 'Заголовки ответа не пришли вовремя. Проверьте доступность провайдера; при медленной инфраструктуре увеличьте UPSTREAM_HEADERS_TIMEOUT_MS.',
      retryable: true,
    },
    504
  );
}

/**
 * Общий апстрим-fetch с классификацией сетевых ошибок и таймаутом заголовков.
 * `redirect: 'manual'` — публичный хост не должен 30x-редиректом увести запрос
 * (вместе с серверным ключом) на приватный адрес (второй шаг SSRF).
 */
export async function fetchUpstream(
  provider: Provider,
  url: string,
  init: RequestInit,
  options?: { headersTimeoutMs?: number }
): Promise<UpstreamOutcome> {
  const timeoutMs = options?.headersTimeoutMs ?? DEFAULT_HEADERS_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, redirect: 'manual', signal: controller.signal });
    return { ok: true, response };
  } catch (error) {
    // Наш таймер — отдельный факт от «сеть недоступна»: подсказка разная.
    if (controller.signal.aborted || isAbortError(error)) {
      return { ok: false, response: headersTimeoutResponse(provider, timeoutMs) };
    }
    return { ok: false, response: networkErrorResponse(provider, error) };
  } finally {
    clearTimeout(timer);
  }
}

/** Ответ-редирект (upstream вернул 3xx, и мы его не разворачиваем). */
export function isRedirect(response: Response): boolean {
  return response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400);
}
