import { describe, it, expect, vi } from 'vitest';
import { DOH_ENDPOINT, isPrivateAddress, verifyPublicEndpoint } from './providers/ssrf';
import type { DnsLookup, DohFetch } from './providers/ssrf';

const lookup = (addresses: string[]): DnsLookup =>
  vi.fn(async () => addresses.map(address => ({ address, family: address.includes(':') ? 6 : 4 })));

type Answers = { A?: Array<{ type: number; data: string }>; AAAA?: Array<{ type: number; data: string }> };

/** DoH-транспорт без сети: отвечаем по запрошенному типу записи. */
const dohFetch = (answers: Answers): DohFetch =>
  vi.fn(async input => {
    const url = new URL(String(input));
    expect(url.origin + url.pathname).toBe(DOH_ENDPOINT);
    const type = url.searchParams.get('type') === 'AAAA' ? 'AAAA' : 'A';
    return new Response(JSON.stringify({ Status: 0, Answer: answers[type] ?? [] }), { status: 200 });
  });

/** DNS-гейт customEndpoint: приватный IP не должен пройти после резолва. */
describe('verifyPublicEndpoint', () => {
  it('пропускает публичный адрес', async () => {
    const result = await verifyPublicEndpoint('https://api.example.com/v1/chat', {
      lookup: lookup(['93.184.216.34']),
    });
    expect(result).toEqual({ ok: true });
  });

  it('отвергает имя, резолвящееся в loopback / link-local / приватную сеть', async () => {
    for (const address of ['127.0.0.1', '169.254.169.254', '10.0.0.5', '192.168.1.1', '::1', 'fd00::1']) {
      const result = await verifyPublicEndpoint('http://localtest.me:8080/v1', {
        lookup: lookup([address]),
      });
      expect(result, address).toEqual({ ok: false, reason: 'private' });
    }
  });

  it('отвергает mixed DNS-ответ, если хоть один адрес приватный', async () => {
    const result = await verifyPublicEndpoint('https://api.example.com/v1', {
      lookup: lookup(['93.184.216.34', '127.0.0.1']),
    });
    expect(result).toEqual({ ok: false, reason: 'private' });
  });

  it('не резолвит заведомо приватный литерал', async () => {
    const resolver = lookup(['93.184.216.34']);
    for (const endpoint of ['http://localhost:11434/v1', 'http://169.254.169.254/latest', 'http://[::1]:8080/']) {
      expect(await verifyPublicEndpoint(endpoint, { lookup: resolver })).toEqual({ ok: false, reason: 'private' });
    }
    expect(resolver).not.toHaveBeenCalled();
  });

  it('отвергает не-resolve и не-http(s) адреса', async () => {
    expect(await verifyPublicEndpoint('https://api.example.com', { lookup: lookup([]) })).toEqual({
      ok: false,
      reason: 'unresolved',
    });
    const failing: DnsLookup = vi.fn(async () => {
      throw new Error('ENOTFOUND');
    });
    expect(await verifyPublicEndpoint('https://api.example.com', { lookup: failing })).toEqual({
      ok: false,
      reason: 'unresolved',
    });
    expect(await verifyPublicEndpoint('file:///etc/passwd', { lookup: lookup([]) })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(await verifyPublicEndpoint('not a url', { lookup: lookup([]) })).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('allowPrivate — явный opt-in: локальный резолв разрешён', async () => {
    const resolver = lookup(['127.0.0.1']);
    expect(await verifyPublicEndpoint('http://localtest.me:11434/v1', { lookup: resolver, allowPrivate: true })).toEqual({
      ok: true,
    });
    expect(resolver).not.toHaveBeenCalled();
  });

  it('пустой endpoint означает адрес провайдера по умолчанию', async () => {
    expect(await verifyPublicEndpoint('')).toEqual({ ok: true });
    expect(await verifyPublicEndpoint(undefined)).toEqual({ ok: true });
  });
});

/** Vercel Edge: `node:dns` недоступен, резолв идёт через Google DNS JSON API. */
describe('verifyPublicEndpoint: DoH fallback', () => {
  it('пропускает публичный адрес и запрашивает A и AAAA', async () => {
    const fetchImpl = dohFetch({
      A: [{ type: 1, data: '93.184.216.34' }],
      AAAA: [{ type: 28, data: '2606:4700::1111' }],
    });
    expect(
      await verifyPublicEndpoint('https://api.example.com/v1', { lookup: null, fetch: fetchImpl })
    ).toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(
      vi.mocked(fetchImpl).mock.calls.map(([input]) => new URL(String(input)).searchParams.get('type'))
    ).toEqual(['A', 'AAAA']);
  });

  it('отвергает приватный адрес из AAAA даже при публичном A', async () => {
    const result = await verifyPublicEndpoint('https://api.example.com/v1', {
      lookup: null,
      fetch: dohFetch({
        A: [{ type: 1, data: '93.184.216.34' }],
        AAAA: [{ type: 28, data: 'fd00::1' }],
      }),
    });
    expect(result).toEqual({ ok: false, reason: 'private' });
  });

  it('отвергает приватный адрес из A', async () => {
    const result = await verifyPublicEndpoint('https://api.example.com/v1', {
      lookup: null,
      fetch: dohFetch({ A: [{ type: 1, data: '127.0.0.1' }] }),
    });
    expect(result).toEqual({ ok: false, reason: 'private' });
  });

  it('без доступного DoH или пустом ответе остаётся unresolved (fail-closed)', async () => {
    const failing: DohFetch = vi.fn(async () => {
      throw new Error('DoH unavailable');
    });
    expect(await verifyPublicEndpoint('https://api.example.com', { lookup: null, fetch: failing })).toEqual({
      ok: false,
      reason: 'unresolved',
    });
    expect(await verifyPublicEndpoint('https://api.example.com', { lookup: null, fetch: dohFetch({}) })).toEqual({
      ok: false,
      reason: 'unresolved',
    });
  });

  it('не обращается к DoH, если node:dns доступен', async () => {
    const fetchImpl = dohFetch({ A: [{ type: 1, data: '127.0.0.1' }] });
    expect(
      await verifyPublicEndpoint('https://api.example.com', {
        lookup: lookup(['93.184.216.34']),
        fetch: fetchImpl,
      })
    ).toEqual({ ok: true });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('isPrivateAddress', () => {
  it('понимает IPv4-mapped IPv6 и не трогает публичные адреса', () => {
    expect(isPrivateAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateAddress('::ffff:7f00:1')).toBe(true);
    expect(isPrivateAddress('fe80::1')).toBe(true);
    expect(isPrivateAddress('2606:4700::1111')).toBe(false);
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
  });
});
