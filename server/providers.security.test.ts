import { describe, it, expect } from 'vitest';
import { resolveApiKey, resolveRateLimitConfig, sanitizeClientKey } from './providers';

/**
 * Ключ провайдера приходит из заголовка `x-provider-key` — то есть из внешнего
 * мира. Проверяем, что управляющие символы отсекаются (включая `\u007f`: он не
 * входит в `\s`, и после перевода регулярки в цикл по code point именно он был
 * главным риском регрессии).
 */
describe('sanitizeClientKey', () => {
  it('пропускает обычный ключ и снимает обрамляющие пробелы', () => {
    expect(sanitizeClientKey('  sk-abc-123  ')).toBe('sk-abc-123');
  });

  it('отбрасывает управляющие символы C0 и DEL', () => {
    expect(sanitizeClientKey('sk-\u0000abc')).toBe('');
    expect(sanitizeClientKey('sk-\u001fabc')).toBe('');
    expect(sanitizeClientKey('sk-\u007fabc')).toBe('');
    expect(sanitizeClientKey('\u0000')).toBe('');
  });

  it('отбрасывает пробелы внутри ключа и пустые значения', () => {
    expect(sanitizeClientKey('sk- abc')).toBe('');
    expect(sanitizeClientKey('   ')).toBe('');
    expect(sanitizeClientKey('')).toBe('');
    expect(sanitizeClientKey(null)).toBe('');
  });

  it('отбрасывает ключ длиннее 512 символов', () => {
    expect(sanitizeClientKey('k'.repeat(512))).toBe('k'.repeat(512));
    expect(sanitizeClientKey('k'.repeat(513))).toBe('');
  });
});

/**
 * Причина отказа по ключу — отдельный факт.
 *
 * «Ключ не настроен» и «ключ прислан, но не принят» требуют разных сообщений:
 * во втором случае автор уже всё настроил, и отправлять его искать
 * несуществующую проблему нельзя.
 */
describe('resolveApiKey', () => {
  it('серверный ключ важнее клиентского', () => {
    // Ключ оператора выдаётся только аутентифицированному запросу при явном
    // `ALLOW_SERVER_KEYS=true` (см. `serverKeysAllowed`), и уже тогда он
    // приоритетнее присланного клиентом.
    expect(
      resolveApiKey(
        'deepseek',
        { DEEPSEEK_API_KEY: 'server', ALLOW_SERVER_KEYS: 'true', PROXY_AUTH_TOKEN: 'token' },
        'client',
        true
      )
    ).toEqual({ key: 'server', source: 'server' });
  });

  it('без токена оператора серверный ключ не выдаётся — работает клиентский', () => {
    expect(
      resolveApiKey(
        'deepseek',
        { DEEPSEEK_API_KEY: 'server', ALLOW_SERVER_KEYS: 'true', PROXY_AUTH_TOKEN: 'token' },
        'client',
        false
      )
    ).toEqual({ key: 'client', source: 'client' });
  });

  it('обычный клиентский ключ принимается', () => {
    expect(resolveApiKey('deepseek', {}, 'sk-ok')).toEqual({ key: 'sk-ok', source: 'client' });
  });

  it('ключа нет вовсе — rejected не ставится', () => {
    expect(resolveApiKey('deepseek', {}, null)).toEqual({ key: '', source: 'none' });
    expect(resolveApiKey('deepseek', {}, '   ')).toEqual({ key: '', source: 'none' });
  });

  it('отброшенный по формату ключ помечается rejected: format', () => {
    expect(resolveApiKey('deepseek', {}, `sk-${'k'.repeat(600)}`)).toEqual({
      key: '',
      source: 'none',
      rejected: 'format',
    });
    expect(resolveApiKey('deepseek', {}, 'sk- bad')).toEqual({
      key: '',
      source: 'none',
      rejected: 'format',
    });
  });

  it('выключенные клиентские ключи — это «не настроен», а не «не принят»', () => {
    expect(resolveApiKey('deepseek', { ALLOW_CLIENT_KEYS: 'false' }, 'sk- bad')).toEqual({
      key: '',
      source: 'none',
    });
  });
});

/**
 * Лимит запросов считается на инстанс прокси, поэтому под свою инфраструктуру
 * его настраивают окружением; без переменных поведение прежнее (30 в минуту).
 */
describe('resolveRateLimitConfig', () => {
  it('по умолчанию — прежние значения', () => {
    expect(resolveRateLimitConfig({})).toEqual({ max: 30, windowMs: 60_000 });
    expect(resolveRateLimitConfig()).toEqual({ max: 30, windowMs: 60_000 });
  });

  it('читает окружение и игнорирует мусор', () => {
    expect(resolveRateLimitConfig({ RATE_LIMIT_MAX: '120', RATE_LIMIT_WINDOW_MS: '30000' })).toEqual({
      max: 120,
      windowMs: 30_000,
    });
    expect(resolveRateLimitConfig({ RATE_LIMIT_MAX: '-5', RATE_LIMIT_WINDOW_MS: 'abc' })).toEqual({
      max: 30,
      windowMs: 60_000,
    });
  });
});
