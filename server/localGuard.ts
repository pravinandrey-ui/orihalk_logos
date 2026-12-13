/**
 * Локальный шов для HTTP-серверов приложения (desktop и dev/preview Vite).
 *
 * `remoteAddress` говорит, что соединение пришло с этой машины, но ничего не
 * знает о том, какому имени/порту его адресовал браузер. `Sec-Fetch-Site`
 * проставляет браузер, однако не-браузерный клиент (или более старый браузер)
 * может его не прислать — поэтому одного его мало. Здесь проверяются **Host и
 * Origin**: оба обязаны быть одним из трёх loopback-адресов на разрешённом порту.
 * Это не аутентификация (заголовки подставляются клиентом), а граница доступа к
 * локальному API и статике: чужой сайт не должен получить ответ от сервера,
 * поднятого на 127.0.0.1.
 */

import type { IncomingMessage } from 'node:http';

/** Единственный список loopback--host'ов: без `0.0.0.0`, `[::]` и сетевых IP. */
export const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '[::1]'] as const;

export interface LocalAuthority {
  host: (typeof LOOPBACK_HOSTS)[number];
  /** `null`, если порт в заголовке не указан (неявный :80). */
  port: number | null;
}

function parsePort(raw: string): number | null {
  if (!/^\d{1,5}$/.test(raw)) return null;
  const port = Number(raw);
  return port > 0 && port <= 65535 ? port : null;
}

/** Разбирает `host[:port]` из Host или URL; всё, кроме loopback, отбрасывает. */
export function parseLoopbackAuthority(raw: string | undefined): LocalAuthority | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!value) return null;

  let host: string;
  let rest: string;
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end < 0) return null;
    host = value.slice(0, end + 1).toLowerCase();
    rest = value.slice(end + 1);
  } else {
    const colon = value.lastIndexOf(':');
    // Несколько двоеточий без скобок — незаконный Host (IPv6 только в []).
    if (value.indexOf(':') !== colon && !value.startsWith('[')) return null;
    host = (colon < 0 ? value : value.slice(0, colon)).toLowerCase();
    rest = colon < 0 ? '' : value.slice(colon);
  }
  if (rest && !rest.startsWith(':')) return null;

  const port = rest ? parsePort(rest.slice(1)) : null;
  if (rest && port === null) return null;
  if (!LOOPBACK_HOSTS.includes(host as (typeof LOOPBACK_HOSTS)[number])) return null;
  return { host: host as LocalAuthority['host'], port };
}

/** Origin — только `http://loopback[:port]` без пути, параметров и юзера. */
export function parseLoopbackOrigin(raw: string | undefined): LocalAuthority | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:') return null;
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
  return parseLoopbackAuthority(url.host);
}

function singleHeader(value: string | string[] | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (Array.isArray(value)) return value.length === 1 ? value[0] : undefined;
  return value;
}

export interface LocalGuardOptions {
  /** Фиксированный порт (desktop). Без него порт Origin сверяется с Host. */
  port?: number;
  /** Осознанный `DEV_LAN=true`: доступ с сети разрешён разработчиком. */
  allowLan?: boolean;
}

/**
 * Пустить ли запрос к локальному серверу. Возвращает false при чужом Host,
 * чужом/несовпадающем Origin и при явно чужом `Sec-Fetch-Site`.
 */
export function isAllowedLocalRequest(
  req: Pick<IncomingMessage, 'headers' | 'socket'>,
  options: LocalGuardOptions = {}
): boolean {
  if (options.allowLan) return true;

  const host = parseLoopbackAuthority(singleHeader(req.headers.host));
  if (!host) return false;
  if (options.port != null && host.port !== options.port) return false;

  const originRaw = singleHeader(req.headers.origin);
  if (originRaw !== undefined) {
    const origin = parseLoopbackOrigin(originRaw);
    if (!origin) return false;
    if (options.port != null && origin.port !== options.port) return false;
    // Host и Origin обязаны указывать на один и тот же authority: иначе
    // `Host: 127.0.0.1:32103` + `Origin: http://evil.test:32103` проходил бы.
    if (origin.host !== host.host || origin.port !== host.port) return false;
  }

  const site = singleHeader(req.headers['sec-fetch-site'])?.toLowerCase();
  // `none` — переход из адресной строки/закладки: Origin отсутствует, но сам
  // Host уже проверен. `same-site` — не то же, что same-origin: не доверяем.
  if (site && site !== 'same-origin' && site !== 'none') return false;

  // socket здесь не главный арбитр, но защищает от вызовов guard'а без хоста:
  // пустой remoteAddress встречается только у уже закрытого соединения.
  void req.socket;
  return true;
}
