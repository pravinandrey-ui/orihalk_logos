import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  createApiMiddleware,
  MAX_REQUEST_BODY_BYTES,
  readBodyWithLimit,
  RequestBodyTooLargeError,
} from '../vite-plugins/llmProxy';

/** Минимальный `IncomingMessage`: нас интересуют поток, заголовки и destroy. */
function fakeRequest(
  headers: Record<string, string | string[]> = {}
): EventEmitter & Pick<IncomingMessage, 'headers' | 'pause' | 'destroy'> {
  const req = new EventEmitter() as EventEmitter & Pick<IncomingMessage, 'headers' | 'pause' | 'destroy'>;
  req.headers = headers;
  req.pause = vi.fn();
  req.destroy = vi.fn();
  return req;
}

function fakeResponse(): EventEmitter & {
  statusCode: number;
  writableEnded: boolean;
  setHeader: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
} {
  const res = new EventEmitter() as ReturnType<typeof fakeResponse>;
  res.statusCode = 200;
  res.writableEnded = false;
  res.setHeader = vi.fn();
  res.end = vi.fn((_chunk?: unknown, callback?: () => void) => {
    res.writableEnded = true;
    res.emit('finish');
    callback?.();
  });
  return res;
}

describe('readBodyWithLimit', () => {
  it('читает тело ровно до лимита', async () => {
    const req = fakeRequest();
    const pending = readBodyWithLimit(req, 8);
    req.emit('data', Buffer.from('12345678'));
    req.emit('end');
    expect(Buffer.from(await pending).toString()).toBe('12345678');
    expect(req.pause).not.toHaveBeenCalled();
  });

  it('считает реальные байты и отказывает на превышении, не копя chunks', async () => {
    const req = fakeRequest();
    const pending = readBodyWithLimit(req, 8);
    req.emit('data', Buffer.from('12345'));
    req.emit('data', Buffer.from('6789'));
    await expect(pending).rejects.toBeInstanceOf(RequestBodyTooLargeError);
    expect(req.pause).toHaveBeenCalled();
    // После отказа обработчик data снят: последующие кадры не попадают в память.
    expect(req.listenerCount('data')).toBe(0);
  });

  it('не доверяет Content-Length и всё равно считает поток', async () => {
    const lying = fakeRequest({ 'content-length': '1' });
    const pending = readBodyWithLimit(lying, 4);
    lying.emit('data', Buffer.from('12345'));
    await expect(pending).rejects.toBeInstanceOf(RequestBodyTooLargeError);

    const oversized = fakeRequest({ 'content-length': String(MAX_REQUEST_BODY_BYTES + 1) });
    const denied = readBodyWithLimit(oversized);
    await expect(denied).rejects.toBeInstanceOf(RequestBodyTooLargeError);
    expect(oversized.pause).toHaveBeenCalled();
  });
});

describe('createApiMiddleware body limit', () => {
  it('возвращает 413 и закрывает соединение после ответа', async () => {
    const middleware = createApiMiddleware({}, { allowLan: true });
    const req = fakeRequest({ 'content-length': String(MAX_REQUEST_BODY_BYTES + 1) });
    Object.assign(req, { url: '/api/llm', method: 'POST' });
    const res = fakeResponse();
    const next = vi.fn();

    middleware(req as unknown as IncomingMessage, res as unknown as ServerResponse, next);
    await new Promise(resolve => setImmediate(resolve));

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(413);
    expect(req.destroy).toHaveBeenCalledTimes(1);
  });

  it('закрывает соединение только в callback res.end, а не до доставки 413', async () => {
    const middleware = createApiMiddleware({}, { allowLan: true });
    const req = fakeRequest({ 'content-length': String(MAX_REQUEST_BODY_BYTES + 1) });
    Object.assign(req, { url: '/api/llm', method: 'POST' });
    const res = fakeResponse();
    let endCallback: (() => void) | undefined;
    res.end = vi.fn((_chunk: unknown, callback?: () => void) => {
      res.writableEnded = true;
      endCallback = callback;
    });

    middleware(req as unknown as IncomingMessage, res as unknown as ServerResponse, vi.fn());
    await new Promise(resolve => setImmediate(resolve));

    expect(res.statusCode).toBe(413);
    expect(res.end).toHaveBeenCalledWith(expect.any(String), expect.any(Function));
    // `writableEnded` уже true, но ответ ещё не ушёл: destroy обязан ждать callback.
    expect(res.writableEnded).toBe(true);
    expect(req.destroy).not.toHaveBeenCalled();
    expect(typeof endCallback).toBe('function');
    endCallback?.();
    expect(req.destroy).toHaveBeenCalledTimes(1);
  });

  it('не путает превышение с внутренней ошибкой 500', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const middleware = createApiMiddleware({}, { allowLan: true });
    const req = fakeRequest();
    Object.assign(req, { url: '/api/models', method: 'POST' });
    const res = fakeResponse();

    middleware(req as unknown as IncomingMessage, res as unknown as ServerResponse, vi.fn());
    req.emit('data', Buffer.alloc(MAX_REQUEST_BODY_BYTES + 1));
    await new Promise(resolve => setImmediate(resolve));

    expect(res.statusCode).toBe(413);
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
