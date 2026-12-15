// secret-allow-file: учебные вымышленные образцы ключа, PEM, JWT и логин:пароль проверяют редакцию
import { describe, it, expect } from 'vitest';
import { redactSecrets, redactText, REDACTED } from '../redact';

const OPENAI_KEY = 'sk-proj-abcdefghijklmnopqrstuvwxyz0123456789';
const GEMINI_KEY = 'AIzaSyD-abcdefghijklmnopqrstuvwxyz1234567';

describe('redactText: секреты в тексте', () => {
  it('заменяет ключ провайдера, даже если он внутри пояснения', () => {
    const text = `Запрос отклонён: x-api-key=${OPENAI_KEY}. Повторите позже.`;

    const result = redactText(text);

    expect(result).not.toContain(OPENAI_KEY);
    expect(result).toContain(REDACTED);
    expect(result).toContain('Повторите позже');
  });

  it('заменяет Bearer-заголовок и ключ Google', () => {
    const text = `Authorization: Bearer ${OPENAI_KEY}; key=${GEMINI_KEY}`;

    const result = redactText(text);

    expect(result).not.toContain(OPENAI_KEY);
    expect(result).not.toContain(GEMINI_KEY);
  });

  it('заменяет приватный ключ целиком и JWT', () => {
    const pem = `-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA${OPENAI_KEY}\n-----END RSA PRIVATE KEY-----`;
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dGhpcy1pcy1zaWduYXR1cmU';

    const result = redactText(`${pem}\n${jwt}`);

    expect(result).not.toContain('PRIVATE KEY');
    expect(result).not.toContain(jwt);
    expect(result).toContain(REDACTED);
  });

  it('заменяет логин и пароль в адресе прокси', () => {
    const result = redactText('Не удалось выйти через https://user:hunter2@proxy.example:8080');

    expect(result).not.toContain('hunter2');
    expect(result).toContain(REDACTED);
  });

  it('не трогает обычные сообщения и короткие тестовые заглушки', () => {
    const text = 'Не удалось прочитать книгу: нет доступа к папке (sk-or-v1-test).';

    expect(redactText(text)).toBe(text);
  });
});

describe('redactSecrets: значения', () => {
  it('заменяет поле с секретным именем целиком', () => {
    const value = {
      settings: { apiKey: 'к', model: 'gpt-4o' },
      headers: { Authorization: `Bearer ${OPENAI_KEY}` },
      nested: [{ accessToken: OPENAI_KEY, title: 'Глава 1' }],
    };

    const result = JSON.stringify(redactSecrets(value));

    expect(result).not.toContain('"к"');
    expect(result).not.toContain(OPENAI_KEY);
    expect(result).toContain('gpt-4o');
    expect(result).toContain('Глава 1');
  });

  it('чистит сообщение и стек ошибки', () => {
    const error = new Error(`Сбой: ${OPENAI_KEY}`);
    error.stack = `Error: Сбой: ${OPENAI_KEY}\n    at call (llmClient.ts:1:1)`;

    const result = JSON.stringify(redactSecrets(error));

    expect(result).not.toContain(OPENAI_KEY);
    expect(result).toContain('llmClient.ts');
  });

  it('не зацикливается на циклических ссылках', () => {
    const value: Record<string, unknown> = { apiKey: OPENAI_KEY };
    value.self = value;

    const result = JSON.stringify(redactSecrets(value));

    expect(result).not.toContain(OPENAI_KEY);
    expect(result).toContain('[Circular]');
  });
});
