import { describe, it, expect } from 'vitest';
import type { IncomingMessage } from 'node:http';
import { isAllowedLocalRequest, parseLoopbackAuthority } from './localGuard';

const PORT = 32103;

function request(
  headers: Record<string, string | string[]>,
  remoteAddress = '127.0.0.1'
): Pick<IncomingMessage, 'headers' | 'socket'> {
  return { headers, socket: { remoteAddress } } as unknown as Pick<IncomingMessage, 'headers' | 'socket'>;
}

/**-Host/Origin-гейт локального сервера: ни أحد из заголовков не должен быть чужим. */
describe('isAllowedLocalRequest', () => {
  it('пропускает все три loopback-хоста на разрешённом порту', () => {
    for (const host of [`127.0.0.1:${PORT}`, `localhost:${PORT}`, `[::1]:${PORT}`]) {
      expect(isAllowedLocalRequest(request({ host }), { port: PORT })).toBe(true);
      expect(
        isAllowedLocalRequest(request({ host, origin: `http://${host}` }), { port: PORT })
      ).toBe(true);
    }
  });

  it('пропускает переход из адресной строки (Origin нет, sec-fetch-site: none)', () => {
    const req = request({ host: `127.0.0.1:${PORT}`, 'sec-fetch-site': 'none' });
    expect(isAllowedLocalRequest(req, { port: PORT })).toBe(true);
  });

  it('отвергает чужой Host, чужой порт и не-loopback адрес', () => {
    expect(isAllowedLocalRequest(request({ host: `evil.test:${PORT}` }), { port: PORT })).toBe(false);
    expect(isAllowedLocalRequest(request({ host: `127.0.0.1:${PORT + 1}` }), { port: PORT })).toBe(false);
    expect(isAllowedLocalRequest(request({ host: `0.0.0.0:${PORT}` }), { port: PORT })).toBe(false);
    expect(isAllowedLocalRequest(request({ host: `localhost.:${PORT}` }), { port: PORT })).toBe(false);
    expect(isAllowedLocalRequest(request({}), { port: PORT })).toBe(false);
  });

  it('отвергает чужой Origin даже при Sec-Fetch-Site: same-origin', () => {
    const req = request({
      host: `127.0.0.1:${PORT}`,
      origin: 'https://evil.test',
      'sec-fetch-site': 'same-origin',
    });
    expect(isAllowedLocalRequest(req, { port: PORT })).toBe(false);
  });

  it('отвергает Origin с другим хостом или портом, включая https', () => {
    const cases = [
      `http://localhost:${PORT}`,
      `http://127.0.0.1:${PORT + 1}`,
      `https://127.0.0.1:${PORT}`,
      'null',
      `http://127.0.0.1:${PORT}/path`,
    ];
    for (const origin of cases) {
      expect(
        isAllowedLocalRequest(request({ host: `127.0.0.1:${PORT}`, origin }), { port: PORT })
      ).toBe(false);
    }
  });

  it('отвергает явно чужой Sec-Fetch-Site, даже если Origin «свой»', () => {
    for (const site of ['cross-site', 'same-site']) {
      const req = request({
        host: `127.0.0.1:${PORT}`,
        origin: `http://127.0.0.1:${PORT}`,
        'sec-fetch-site': site,
      });
      expect(isAllowedLocalRequest(req, { port: PORT })).toBe(false);
    }
  });

  it('не доверяет дублированным заголовкам', () => {
    const req = request({ host: [`127.0.0.1:${PORT}`, 'evil.test:80'] });
    expect(isAllowedLocalRequest(req, { port: PORT })).toBe(false);
  });

  it('без фиксированного порта сверяет Origin с Host', () => {
    expect(isAllowedLocalRequest(request({ host: 'localhost:5173', origin: 'http://localhost:5173' }))).toBe(true);
    expect(isAllowedLocalRequest(request({ host: 'localhost:5173', origin: 'http://localhost:5174' }))).toBe(false);
  });

  it('DEV_LAN явно снимает гейт', () => {
    expect(isAllowedLocalRequest(request({ host: 'evil.test:80' }), { allowLan: true })).toBe(true);
  });
});

describe('parseLoopbackAuthority', () => {
  it('разбирает IPv6 в скобках и не принимает голый IPv6', () => {
    expect(parseLoopbackAuthority('[::1]:32103')).toEqual({ host: '[::1]', port: PORT });
    expect(parseLoopbackAuthority('::1')).toBeNull();
    expect(parseLoopbackAuthority('127.0.0.1:abc')).toBeNull();
  });
});
