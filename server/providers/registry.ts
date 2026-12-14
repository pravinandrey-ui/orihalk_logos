/**
 * Реестр провайдеров и их адреса.
 *
 * Кто есть кто: список провайдеров, переменные окружения с ключами, разрешённые origin, проверка канонических адресов и приватных хостов, определение прокси-URL.
 */

import type { BuildOptions, Provider, ProxyEnv } from './types';

export const PROVIDERS: Provider[] = [
  'openai',
  'anthropic',
  'gemini',
  'deepseek',
  'openrouter',
  'opencodeGo',
];

export const PROVIDER_ENV_KEYS: Record<Provider, string> = {
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  gemini: 'GEMINI_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  opencodeGo: 'OPENCODE_GO_API_KEY',
};

/**
 * Канонические origin'ы провайдеров. Серверный ключ НИКОГДА не должен уходить
 * на хост, не входящий в этот список: иначе прокси превращается в канал
 * эксфильтрации ключа (клиент подсовывает `customEndpoint` на свой сервер).
 */
export const PROVIDER_ORIGINS: Record<Provider, string> = {
  openai: 'https://api.openai.com',
  anthropic: 'https://api.anthropic.com',
  gemini: 'https://generativelanguage.googleapis.com',
  deepseek: 'https://api.deepseek.com',
  openrouter: 'https://openrouter.ai',
  opencodeGo: 'https://opencode.ai',
};

export function isProvider(value: unknown): value is Provider {
  return typeof value === 'string' && (PROVIDERS as string[]).includes(value);
}

/* ------------------------------------------------------------------ */
/* Возможности моделей (серверный дубликат клиентской логики)          */
/* ------------------------------------------------------------------ */

export function serverIsReasoner(provider: Provider, model: string): boolean {
  const m = (model || '').toLowerCase();
  if (provider === 'deepseek' && m.includes('reasoner')) return true;
  if (/(^|[/:-])(o1|o3|o4|r1|reasoner|reasoning)([:/-]|$)/.test(m)) return true;
  if (m.includes('o1-') || m.includes('o3-') || m.includes('o4-')) return true;
  return false;
}

/* ------------------------------------------------------------------ */
/* Валидация кастомных endpoint'ов (SSRF-защита)                       */
/* ------------------------------------------------------------------ */

/**
 * Убирает скобки/zone-id/хвостовые точки и приводит хост к сравнению.
 *
 * Хвостовая точка — валидная форма того же имени (`localhost.`,
 * `metadata.google.internal.` резолвятся как их не-точечные версии), поэтому
 * снимать её обязательно **до** сравнений: иначе одним символом обходится весь
 * список приватных хостов.
 */
export function normalizeHost(host: string): string {
  let h = (host || '').trim().toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  const pct = h.indexOf('%');
  if (pct !== -1) h = h.slice(0, pct);
  return h.replace(/\.+$/, '');
}

export function parseIPv4(host: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some(p => p > 255)) return null;
  return parts;
}

export function isPrivateIPv4(parts: number[]): boolean {
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10/8
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
  if (a === 192 && b === 168) return true; // 192.168/16
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  if (a === 192 && b === 0) return true; // 192.0.0/24, 192.0.2/24
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18/15
  if (a >= 224) return true; // multicast 224/4 + reserved 240/4
  return false;
}

export function isPrivateIPv6(host: string): boolean {
  if (host === '::1' || host === '::' || host === '0:0:0:0:0:0:0:1') return true;
  // IPv4-mapped / IPv4-compatible IPv6: ::ffff:127.0.0.1 и ::ffff:7f00:1
  const dotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(host);
  if (dotted) {
    const v4 = parseIPv4(dotted[1]);
    return v4 ? isPrivateIPv4(v4) : true;
  }
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return isPrivateIPv4([hi >> 8, hi & 0xff, lo >> 8, lo & 0xff]);
  }
  if (/^fe[89ab][0-9a-f]*:/.test(host)) return true; // link-local fe80::/10
  if (/^f[cd][0-9a-f]*:/.test(host)) return true; // unique-local fc00::/7
  return false;
}

export function isPrivateHost(host: string): boolean {
  const h = normalizeHost(host);
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (h === 'metadata.google.internal' || h.endsWith('.internal')) return true;
  if (h.endsWith('.local')) return true;
  const v4 = parseIPv4(h);
  if (v4) return isPrivateIPv4(v4);
  if (h.includes(':')) return isPrivateIPv6(h);
  return false;
}

export function normalizeEndpoint(raw: string | undefined, options?: BuildOptions): string {
  if (options?.allowCustomEndpoint === false) return '';
  if (!raw || !raw.trim()) return '';
  const trimmed = raw.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return '';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
  // Сравнения идут по нормализованному хосту (без скобок, zone-id и хвостовой
  // точки) — иначе `localhost.` и `metadata.google.internal.` проходили мимо.
  const host = normalizeHost(url.hostname);
  // Всегда блокируем сервисы метаданных облака
  if (host === '169.254.169.254' || host === 'metadata.google.internal') return '';
  if (!options?.allowPrivate && isPrivateHost(host)) return '';
  return trimmed;
}

/**
 * Проверяет, лежит ли `customEndpoint` на каноническом origin провайдера.
 * Используется как жёсткий гейт для серверного ключа: с ним endpoint обязан
 * указывать на официальный хост провайдера, иначе запрос отклоняется.
 */
export function isCanonicalEndpoint(provider: Provider, raw: string | undefined): boolean {
  const normalized = normalizeEndpoint(raw);
  if (!normalized) return false;
  try {
    return new URL(normalized).origin === PROVIDER_ORIGINS[provider];
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Сборка upstream-запроса                                             */
/* ------------------------------------------------------------------ */

/**
 * Прячет логин/пароль прокси в диагностических ответах: наружу (и в UI) уходит
 * только адрес хоста, без учётных данных из `HTTPS_PROXY`/`LLM_PROXY_URL`.
 */
export function maskProxyCredentials(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.replace(/\/\/[^/@]*@/, '//');
}

/** Определяет заданный исходящий прокси из окружения. */
export function detectProxyUrl(env: ProxyEnv): string | undefined {
  return (
    env.LLM_PROXY_URL ||
    env.HTTPS_PROXY ||
    env.https_proxy ||
    env.HTTP_PROXY ||
    env.http_proxy ||
    env.ALL_PROXY ||
    env.all_proxy ||
    undefined
  );
}
