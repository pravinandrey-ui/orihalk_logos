import { describe, expect, it } from 'vitest';
import {
  AppError,
  classifyError,
  isAbortError,
  toAppError,
  toUserMessage,
} from '../appError';
import { ERROR_MESSAGES } from '../../data/errorMessages';

/** Ошибка с HTTP-полями — так их приносит `llmClient`/прокси. */
function httpError(status: number, message = 'boom'): Error {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  return error;
}

describe('classifyError: код ошибки вместо разбора текста', () => {
  it('отмена не считается ошибкой', () => {
    expect(isAbortError({ name: 'AbortError' })).toBe(true);
    expect(classifyError(Object.assign(new Error('x'), { name: 'AbortError' }))).toBe('aborted');
  });

  it('переполнение квоты браузера — storage, а не лимит провайдера', () => {
    expect(classifyError(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }))).toBe(
      'storage'
    );
  });

  it('HTTP-статусы раскладываются по смыслу', () => {
    expect(classifyError(httpError(401))).toBe('auth');
    expect(classifyError(httpError(403))).toBe('auth');
    expect(classifyError(httpError(429))).toBe('quota');
    expect(classifyError(httpError(402))).toBe('quota');
    expect(classifyError(httpError(503))).toBe('network');
  });

  it('доменные сигналы: insufficient_quota, ZodError, SyntaxError', () => {
    expect(classifyError(Object.assign(new Error('x'), { code: 'insufficient_quota' }))).toBe(
      'quota'
    );
    expect(classifyError(Object.assign(new Error('x'), { name: 'ZodError' }))).toBe('validation');
    expect(classifyError(new SyntaxError('Unexpected token < in JSON'))).toBe('parse');
  });

  it('сообщения о сети и лимите распознаются без статуса', () => {
    expect(classifyError(new Error('Failed to fetch'))).toBe('network');
    expect(classifyError(new Error('rate limit exceeded'))).toBe('quota');
    expect(classifyError(new Error('совсем непонятно'))).toBe('unknown');
  });

  it('AppError сохраняет свой код при повторной обработке', () => {
    const error = new AppError('нет ключа', { code: 'auth' });
    expect(classifyError(error)).toBe('auth');
    expect(toAppError(error)).toBe(error);
  });
});

describe('toUserMessage: у ошибки всегда есть текст для пользователя', () => {
  it('берёт сообщение из Error', () => {
    expect(toUserMessage(new Error('Модель вернула пустой ответ'))).toBe(
      'Модель вернула пустой ответ'
    );
  });

  it('неизвестное значение уходит в fallback, а не в пустую строку', () => {
    expect(toUserMessage({ weird: true }, 'Не удалось сохранить')).toBe('Не удалось сохранить');
  });

  it('без сообщения показывает дефолт по коду', () => {
    expect(toUserMessage(Object.assign(new Error(''), { name: 'QuotaExceededError' }))).toBe(
      ERROR_MESSAGES.storage
    );
  });

  it('toAppError заполняет код и userMessage', () => {
    const app = toAppError(httpError(429), '', { scope: 'runner' });
    expect(app.code).toBe('quota');
    expect(app.userMessage).toBe('boom');
    expect(app.context).toEqual({ scope: 'runner' });
  });

  it('userMessage по умолчанию берётся из реестра', () => {
    const app = new AppError('', { code: 'network' });
    expect(app.userMessage).toBe(ERROR_MESSAGES.network);
  });
});
