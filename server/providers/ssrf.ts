/**
 * SSRF-защита customEndpoint на этапе DNS.
 *
 * `normalizeEndpoint` отсекает приватные **литералы** (`127.0.0.1`,
 * `localhost`, `169.254.169.254`), но имя вроде `localtest.me` или
 * `metadata.google.internal.evil.test` может резолвиться в приватный IP — и
 * тогда прокси уходил бы на внутренний сервис уже после проверки строки.
 * Перед запросом резолвим имя и запрещаем любой приватный/loopback/link-local
 * адрес среди результатов. Полноценный pinning IP через undici-агент здесь не
 * делаем: остаётся гонка между резолвом и повторным резолвом внутри `fetch`
 * (DNS rebinding), см. SECURITY.md / итог аудита.
 *
 * Модуль не импортирует `node:dns` статически: те же обработчики работают в
 * Vercel Edge, где этого модуля нет. Резолв подгружается динамически; если
 * `node:dns` недоступен (Edge), используется DoH (Google DNS JSON API) с
 * таймаутом 3 с. Оба источника проверяются по A и AAAA, а приватный адрес в
 * любом ответе даёт отказ. Если ни один резолвер не ответил — fail-closed с
 * причиной `unresolved` (отличается от `private`).
 */

import { isPrivateHost, isPrivateIPv4, isPrivateIPv6, normalizeHost, parseIPv4 } from './registry';

export interface ResolvedAddress {
  address: string;
  family?: number;
}

/** Инъекция резолвера в тестах: в проде берётся `node:dns/promises.lookup`. */
export type DnsLookup = (hostname: string) => Promise<ResolvedAddress[]>;

/** DoH как замена `node:dns` в Edge: тот же контракт, transport подменяется в тестах. */
export type DohFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** Публичный резолвер: адрес фиксирован кодом, клиент его подменить не может. */
export const DOH_ENDPOINT = 'https://dns.google/resolve';
export const DOH_TIMEOUT_MS = 3000;

let cachedLookup: DnsLookup | null | undefined;

/**
 * `null` означает «модуля нет» (Edge), а не «имя не найдено». Только в этом
 * случае вызывается DoH: ошибка действительно доступного `node:dns` остаётся
 * отказом `unresolved` и не маскируется вторым резолвером.
 */
async function nodeLookup(hostname: string): Promise<ResolvedAddress[] | null> {
  if (cachedLookup === undefined) {
    try {
      const specifier = 'node:dns/promises';
      const dns = (await import(/* @vite-ignore */ specifier)) as {
        lookup?: (host: string, options: { all: true }) => Promise<Array<{ address: string; family: number }>>;
      };
      const lookupFn = dns.lookup;
      cachedLookup = typeof lookupFn === 'function' ? host => lookupFn(host, { all: true }) : null;
    } catch {
      cachedLookup = null;
    }
  }
  return cachedLookup ? cachedLookup(hostname) : null;
}

interface DohAnswer {
  type?: number;
  data?: string;
}

/**
 * Резолв через DNS-over-HTTPS. Запрашиваем A и AAAA отдельно: JSON API Google
 * по умолчанию отдаёт только A. Ответы фильтруются по типу записи, чтобы CNAME
 * не прошёл как IP. Любой сбой/таймаут — `null` (fail-closed).
 */
export async function dohLookup(hostname: string, fetchImpl: DohFetch = globalThis.fetch): Promise<ResolvedAddress[] | null> {
  if (typeof fetchImpl !== 'function') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOH_TIMEOUT_MS);
  try {
    const requests = ([['A', 1, 4], ['AAAA', 28, 6]] as const).map(async ([type, recordType, family]) => {
      const url = `${DOH_ENDPOINT}?name=${encodeURIComponent(hostname)}&type=${type}`;
      const response = await fetchImpl(url, { signal: controller.signal });
      if (!response.ok) return [] as ResolvedAddress[];
      const payload = (await response.json()) as { Answer?: DohAnswer[] };
      return (payload.Answer ?? [])
        .filter(answer => answer.type === recordType && typeof answer.data === 'string')
        .map(answer => ({ address: answer.data as string, family }));
    });
    const answers = await Promise.all(requests);
    return answers.flat();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Приватный ли IPv4/IPv6-адрес, пришедший из DNS (не из строки хоста). */
export function isPrivateAddress(raw: string): boolean {
  const address = normalizeHost(raw);
  const v4 = parseIPv4(address);
  if (v4) return isPrivateIPv4(v4);
  return isPrivateIPv6(address);
}

export type EndpointVerdict = { ok: true } | { ok: false; reason: 'invalid' | 'private' | 'unresolved' };

export interface VerifyEndpointOptions {
  /**
   * Тестовый/альтернативный резолвер. `null` явно означает «node:dns недоступен»
   * (Vercel Edge) — тогда проверка идёт через DoH.
   */
  lookup?: DnsLookup | null;
  /** DoH-транспорт (по умолчанию `globalThis.fetch`); подменяется в тестах. */
  fetch?: DohFetch;
  /** Явный opt-in оператора на локальные/приватные endpoints. */
  allowPrivate?: boolean;
}

/**
 * Проверяет, что кастомный endpoint ведёт только на публичный адрес.
 * Пустой endpoint (значит, используется адрес провайдера по умолчанию) не
 * проверяется: канонические хосты заданы кодом.
 */
export async function verifyPublicEndpoint(
  raw: string | undefined,
  options: VerifyEndpointOptions = {}
): Promise<EndpointVerdict> {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { ok: true };
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: 'invalid' };

  const host = normalizeHost(url.hostname);
  if (isPrivateHost(host)) return { ok: false, reason: 'private' };
  if (options.allowPrivate) return { ok: true };

  const lookup = options.lookup === undefined ? nodeLookup : options.lookup;
  let addresses: ResolvedAddress[] | null;
  if (lookup) {
    try {
      addresses = await lookup(host);
    } catch {
      return { ok: false, reason: 'unresolved' };
    }
    // Пустой ответ резолвера — это «имя не найдено», а не сигнал пробовать DoH.
    if (!addresses || addresses.length === 0) return { ok: false, reason: 'unresolved' };
  } else {
    // Edge: node:dns недоступен, последний шанс — публичный DoH.
    addresses = await dohLookup(host, options.fetch ?? globalThis.fetch);
    if (!addresses || addresses.length === 0) return { ok: false, reason: 'unresolved' };
  }
  if (addresses.some(address => isPrivateAddress(address.address))) return { ok: false, reason: 'private' };
  return { ok: true };
}
