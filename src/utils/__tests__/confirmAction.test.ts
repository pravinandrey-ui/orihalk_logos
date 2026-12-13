import { describe, expect, it, vi } from 'vitest';
import {
  askConfirm,
  resolveConfirm,
  subscribeConfirm,
  type ConfirmRequest,
} from '../confirmAction';

const request = (title: string): ConfirmRequest => ({ title, danger: true });

describe('askConfirm', () => {
  it('резолвится «да» по подтверждению', async () => {
    const seen: ConfirmRequest[] = [];
    const unsubscribe = subscribeConfirm(req => seen.push(req));

    const answer = askConfirm(request('Удалить главу?'));
    expect(seen.map(req => req.title)).toEqual(['Удалить главу?']);

    resolveConfirm(true);
    await expect(answer).resolves.toBe(true);
    unsubscribe();
  });

  it('резолвится «нет» по отказу', async () => {
    const unsubscribe = subscribeConfirm(() => {});
    const answer = askConfirm(request('Удалить книгу?'));
    resolveConfirm(false);
    await expect(answer).resolves.toBe(false);
    unsubscribe();
  });

  it('без слушателя отвечает «нет», а не висит', async () => {
    await expect(askConfirm(request('Удалить?'))).resolves.toBe(false);
  });

  it('второй запрос резолвит первый как «нет»', async () => {
    const unsubscribe = subscribeConfirm(() => {});

    const first = askConfirm(request('Первый?'));
    const second = askConfirm(request('Второй?'));

    await expect(first).resolves.toBe(false);
    resolveConfirm(true);
    await expect(second).resolves.toBe(true);

    unsubscribe();
  });

  it('повторный resolveConfirm ничего не ломает', async () => {
    const unsubscribe = subscribeConfirm(() => {});
    const answer = askConfirm(request('Один раз?'));
    resolveConfirm(true);
    expect(() => resolveConfirm(true)).not.toThrow();
    await expect(answer).resolves.toBe(true);
    unsubscribe();
  });
});

describe('subscribeConfirm', () => {
  it('отписка снимает слушателя', async () => {
    const handler = vi.fn();
    const unsubscribe = subscribeConfirm(handler);
    unsubscribe();

    await askConfirm(request('Удалить?'));
    expect(handler).not.toHaveBeenCalled();
  });

  it('поздний подписчик получает открытый запрос', async () => {
    const first = subscribeConfirm(() => {});
    const answer = askConfirm(request('Поздний?'));

    const late = vi.fn();
    const unsubscribeLate = subscribeConfirm(late);
    expect(late).toHaveBeenCalledTimes(1);

    resolveConfirm(false);
    await expect(answer).resolves.toBe(false);

    first();
    unsubscribeLate();
  });
});
