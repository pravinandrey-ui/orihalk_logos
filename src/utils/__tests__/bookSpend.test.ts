import { describe, it, expect } from 'vitest';
import {
  addSpend,
  emptyBookSpend,
  readBookSpend,
  sumBookRequests,
  untaggedRequests,
  withBookSpend,
} from '../bookSpend';

/**
 * Расход по книге: чистый слой агрегата `byBook`.
 *
 * Ключевые обещания: пустая книга показывает нули, приращения складываются без
 * мутации входа, а «вызовы без привязки к книге» — это разница общего итога и
 * привязанных сумм, а не догадка.
 */

describe('bookSpend', () => {
  it('пустая книга — нули и время 0', () => {
    expect(emptyBookSpend()).toMatchObject({
      requests: 0,
      externalRequests: 0,
      failedRequests: 0,
      totalTokens: 0,
      savedTokens: 0,
      lastAt: 0,
    });
  });

  it('addSpend складывает приращения и не мутирует вход', () => {
    const base = emptyBookSpend();
    const next = addSpend(base, {
      requests: 2,
      promptTokens: 100,
      completionTokens: 50,
      totalTokens: 150,
      savedTokens: 40,
      at: 1000,
    });

    expect(base.requests).toBe(0);
    expect(next.requests).toBe(2);
    expect(next.totalTokens).toBe(150);
    expect(next.lastAt).toBe(1000);
  });

  it('lastAt — самый поздний вызов', () => {
    const first = addSpend(undefined, { requests: 1, at: 5000 });
    const second = addSpend(first, { requests: 1, at: 1000 });
    expect(second.lastAt).toBe(5000);
  });

  it('отрицательные приращения не ломают агрегат', () => {
    const spend = addSpend(undefined, { requests: -5, totalTokens: -10 });
    expect(spend.requests).toBe(0);
    expect(spend.totalTokens).toBe(0);
  });

  it('readBookSpend: нет книги или записи — пустой агрегат', () => {
    const byBook = { 'book-1': addSpend(undefined, { requests: 3 }) };
    expect(readBookSpend(byBook, 'book-1').requests).toBe(3);
    expect(readBookSpend(byBook, 'book-2').requests).toBe(0);
    expect(readBookSpend(byBook, null).requests).toBe(0);
    expect(readBookSpend(undefined, 'book-1').requests).toBe(0);
  });

  it('withBookSpend не мутирует вход и складывает приращения', () => {
    const byBook = { 'book-1': addSpend(undefined, { requests: 1, at: 1000 }) };
    const next = withBookSpend(byBook, 'book-1', { requests: 2, totalTokens: 30, at: 2000 });

    expect(byBook['book-1'].requests).toBe(1);
    expect(next['book-1'].requests).toBe(3);
    expect(next['book-1'].totalTokens).toBe(30);
    expect(next['book-1'].lastAt).toBe(2000);
  });

  it('withBookSpend без bookId возвращает тот же объект, не создавая запись', () => {
    const byBook = { 'book-1': emptyBookSpend() };
    expect(withBookSpend(byBook, undefined, { requests: 1 })).toBe(byBook);
    expect(withBookSpend(byBook, null, { requests: 1 })).toBe(byBook);
    expect(withBookSpend(byBook, '', { requests: 1 })).toBe(byBook);
    expect(Object.keys(byBook)).toEqual(['book-1']);
  });

  it('разница «книга vs приложение» — это непривязанные вызовы', () => {
    const byBook = {
      'book-1': addSpend(undefined, { requests: 4 }),
      'book-2': addSpend(undefined, { requests: 1 }),
    };
    expect(sumBookRequests(byBook)).toBe(5);
    expect(untaggedRequests(7, byBook)).toBe(2);
    // Ноль и расхождение не дают отрицательного числа.
    expect(untaggedRequests(3, byBook)).toBe(0);
    expect(untaggedRequests(0, undefined)).toBe(0);
  });
});
