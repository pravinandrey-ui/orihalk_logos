/**
 * Защита прокси: ключи, origin, лимиты.
 *
 * Прокси открыт в интернет, поэтому здесь живёт вся его защита: проверка присланного ключа, разрешённые origin, лимит запросов на IP и общий guard доступа.
 *
 * **Серверные ключи — только за токеном.** `Sec-Fetch-Site`/`Origin` проставляет
 * браузер, но любой не-браузерный клиент подставляет их сам, поэтому origin —
 * это защита от CSRF, а не аутентификация. Ключи оператора (`*_API_KEY`)
 * выдаются запросу лишь тогда, когда он предъявил `Authorization: Bearer
 * <PROXY_AUTH_TOKEN>`, а оператор осознанно включил `ALLOW_SERVER_KEYS=true`.
 * Без этого прокси работает только с ключом вызывающего (`x-provider-key`).
 */

import type { Provider, ProxyEnv } from './types';
import { PROVIDER_ENV_KEYS } from './registry';
import { jsonResponse } from './errors';

/** Управляющий символ C0 или DEL — в ключе провайдера их быть не может. */
export function hasControlChar(value: string): boolean {
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Ключи провайдеров — короткие однострочные токены без пробелов и управляющих
 * символов. Управляющие символы проверяются циклом по code point: регулярка с
 * ними в классе ловила бы `no-control-regex` и хуже читалась.
 */
export function sanitizeClientKey(raw: string | null): string {
  if (!raw) return '';
  const key = raw.trim();
  if (!key || key.length > 512) return '';
  if (hasControlChar(key) || /\s/.test(key)) return '';
  return key;
}

export type KeySource = 'server' | 'client' | 'none';

/* ------------------------------------------------------------------ */
/* Аутентификация прокси (единственная защита серверных ключей)        */
/* ------------------------------------------------------------------ */

/** Сравнение строк без утечки по времени (длина + посимвольный XOR). */
export function safeEqual(left: string, right: string): boolean {
  const length = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < length; i++) {
    diff |= (left.charCodeAt(i) || 0) ^ (right.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export function readProxyToken(env: ProxyEnv): string {
  return (env.PROXY_AUTH_TOKEN || '').trim();
}

/** Запрос предъявил токен оператора (`Authorization: Bearer …`). */
export function isAuthenticatedProxyRequest(req: Request, env: ProxyEnv): boolean {
  const token = readProxyToken(env);
  if (!token) return false;
  const header = (req.headers.get('authorization') || '').trim();
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return false;
  return safeEqual(match[1].trim(), token);
}

/**
 * Можно ли отдать этому запросу серверный ключ. Закрыто по умолчанию: и токен,
 * и явный opt-in `ALLOW_SERVER_KEYS=true` — оба должны быть на месте.
 */
export function serverKeysAllowed(env: ProxyEnv, authenticated: boolean): boolean {
  if (!authenticated) return false;
  if (env.ALLOW_SERVER_KEYS !== 'true') return false;
  return readProxyToken(env).length > 0;
}

/** Почему присланный ключ не принят: пусто (`none`) или отброшен по формату. */
export type KeyRejection = 'format';

export interface ResolvedApiKey {
  key: string;
  source: KeySource;
  /**
   * Ключ прислали, но он не прошёл проверку формата. Отдельный факт: «ключа нет»
   * и «ключ не принят» требуют разных сообщений автору.
   */
  rejected?: KeyRejection;
}

export function resolveApiKey(
  provider: Provider,
  env: ProxyEnv,
  clientKey: string | null,
  authenticated = false
): ResolvedApiKey {
  const serverKey = (env[PROVIDER_ENV_KEYS[provider]] || '').trim();
  if (serverKey && serverKeysAllowed(env, authenticated)) return { key: serverKey, source: 'server' };
  const allowClientKeys = env.ALLOW_CLIENT_KEYS !== 'false';
  if (allowClientKeys) {
    const client = sanitizeClientKey(clientKey);
    if (client) return { key: client, source: 'client' };
    if ((clientKey || '').trim()) return { key: '', source: 'none', rejected: 'format' };
  }
  return { key: '', source: 'none' };
}

/* ------------------------------------------------------------------ */
/* Ограничение доступа: origin + rate limit                            */
/* ------------------------------------------------------------------ */

export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX = 30;
export const rateBuckets = new Map<string, { count: number; resetAt: number }>();

/**
 * Лимит считается на инстанс прокси, поэтому под свою инфраструктуру его
 * настраивают окружением: `RATE_LIMIT_MAX` и `RATE_LIMIT_WINDOW_MS`.
 * Пустое или нечисловое значение — прежние умолчания (поведение не меняется).
 */
export interface RateLimitConfig {
  max: number;
  windowMs: number;
}

function readPositiveInt(raw: string | undefined, fallback: number): number {
  const value = Number((raw || '').trim());
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.round(value);
}

export function resolveRateLimitConfig(env?: ProxyEnv): RateLimitConfig {
  return {
    max: readPositiveInt(env?.RATE_LIMIT_MAX, RATE_LIMIT_MAX),
    windowMs: readPositiveInt(env?.RATE_LIMIT_WINDOW_MS, RATE_LIMIT_WINDOW_MS),
  };
}

export function hostOfURL(value: string): string {
  try {
    return new URL(value).host.toLowerCase();
  } catch {
    return '';
  }
}

export function originOfURL(value: string): string {
  try {
    return new URL(value).origin.toLowerCase();
  } catch {
    return '';
  }
}

export function isAllowListed(req: Request, env: ProxyEnv): boolean {
  const source = req.headers.get('origin') || req.headers.get('referer') || '';
  const sourceHost = hostOfURL(source);
  const sourceOrigin = originOfURL(source);
  const allowList = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
  if (sourceOrigin && allowList.includes(sourceOrigin)) return true;
  if (sourceHost && allowList.includes(sourceHost)) return true;
  return false;
}

/**
 * Пропускает только запросы из «своего» браузерного контекста (или из явно
 * разрешённых через `ALLOWED_ORIGINS`).
 *
 * Это защита от чужого сайта (CSRF/чужая вкладка), **не аутентификация**:
 * не-браузерный клиент подставляет `Sec-Fetch-Site` и `Origin` сам. Поэтому
 * серверные ключи выдаются отдельно, по токену (`serverKeysAllowed`), и гейт
 * здесь не может быть единственной защитой.
 */
export function isAllowedOrigin(req: Request, env: ProxyEnv): boolean {
  // `Sec-Fetch-Site` проставляет сам браузер, страница/скрипт его подделать не
  // может — это надёжный признак same-origin запроса (в т.ч. за reverse-proxy).
  const site = (req.headers.get('sec-fetch-site') || '').toLowerCase();
  if (site === 'same-origin') return true;
  if (site === 'cross-site' || site === 'same-site') return isAllowListed(req, env);

  // Нет Sec-Fetch-Site (не-браузер или старый браузер): требуем совпадения
  // Origin/Referer с хостом запроса либо явного разрешения.
  const reqHost = hostOfURL(req.url);
  const source = req.headers.get('origin') || req.headers.get('referer') || '';
  const sourceHost = hostOfURL(source);
  if (sourceHost && reqHost && sourceHost === reqHost) return true;
  return isAllowListed(req, env);
}

/**
 * IP клиента для лимита — из заголовков, которые выставляет edge-платформа, а не
 * первый элемент `x-forwarded-for` (его дописывает клиент, и ротация значения
 * обходила лимит). Лимит — не граница безопасности, но и обходиться одним
 * заголовком он не должен.
 */
export function clientIp(req: Request): string {
  for (const header of ['x-real-ip', 'cf-connecting-ip', 'x-vercel-forwarded-for']) {
    const value = (req.headers.get(header) || '').trim();
    if (value) return value.split(',')[0].trim();
  }
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    // Последний хоп дописывает ближайший к серверу прокси: подставленные
    // клиентом значения живут в начале списка.
    const hops = xff
      .split(',')
      .map(hop => hop.trim())
      .filter(Boolean);
    if (hops.length > 0) return hops[hops.length - 1];
  }
  return 'unknown';
}

/** Простой per-IP лимит (fixed window) на инстанс. */
export function checkRateLimit(
  req: Request,
  env?: ProxyEnv
): { ok: boolean; retryAfter: number } {
  const config = resolveRateLimitConfig(env);
  const now = Date.now();
  if (rateBuckets.size > 5000) {
    for (const [k, b] of rateBuckets) if (b.resetAt <= now) rateBuckets.delete(k);
  }
  const key = clientIp(req);
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + config.windowMs });
    return { ok: true, retryAfter: 0 };
  }
  if (bucket.count >= config.max) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  }
  bucket.count++;
  return { ok: true, retryAfter: 0 };
}

/** Origin + rate limit гейт. Возвращает Response при отказе либо null. */
export function proxyAccessGuard(req: Request, env: ProxyEnv): Response | null {
  if (!isAllowedOrigin(req, env)) {
    return jsonResponse({ error: 'Запрос отклонён: недопустимый origin.' }, 403);
  }
  const limit = checkRateLimit(req, env);
  if (!limit.ok) {
    return jsonResponse(
      { error: 'Слишком много запросов. Повторите позже.', code: 'rate_limit' },
      429,
      { 'Retry-After': String(limit.retryAfter) }
    );
  }
  return null;
}
