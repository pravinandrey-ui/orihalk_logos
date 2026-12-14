import { describe, expect, it } from 'vitest';
import { isTransientModelError } from '../useContinuousGeneration';

describe('isTransientModelError', () => {
  it('узнаёт обрыв локального сервера и сети', () => {
    expect(isTransientModelError('HTTP 502: {"error":"relay: connect ECONNREFUSED 192.168.1.134:8080"}')).toBe(true);
    expect(isTransientModelError('Failed to fetch')).toBe(true);
    expect(isTransientModelError('socket hang up')).toBe(true);
    expect(isTransientModelError('HTTP 503: upstream unavailable')).toBe(true);
  });

  it('не повторяет смысловые ошибки', () => {
    expect(isTransientModelError('Не настроен API-ключ')).toBe(false);
    expect(isTransientModelError('Модель вернула пустой ответ')).toBe(false);
  });
});
