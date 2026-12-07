import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BookAsset } from '../../types/cover';
import { getBookList, saveBookToStorage } from '../storage';
import { initStorage, resetStorage } from '../storage/index';
import { flushMemoryCache } from '../storage/memoryCache';
import { listAssets, putAsset } from '../storage/assetStore';
import {
  BOOK_BACKUP_FORMAT,
  collectBookAssets,
  exportBookBackupJson,
  importBookJson,
} from '../workspaceTransfer';
import { makeBook } from '../../test/factories';
import { makeFakeDriver, type FakeDriver } from './storage/fakeDriver';

/**
 * Вложения в бэкапе: обложка и иллюстрации — часть книги. Без них восстановление
 * оставляло бы `assetId` без файла, то есть «битые» картинки в тексте.
 */

let driver: FakeDriver;

beforeEach(async () => {
  driver = makeFakeDriver();
  await initStorage({ driver });
});

afterEach(() => {
  resetStorage();
});

function asset(bookId: string, id = 'asset-1'): BookAsset {
  return {
    id,
    bookId,
    kind: 'illustration',
    mime: 'image/png',
    width: 4,
    height: 4,
    sizeBytes: 4,
    createdAt: 1,
    data: 'AAAA',
  };
}

describe('вложения в бэкапе книги', () => {
  it('экспорт кладёт вложения, импорт переносит их на id копии', async () => {
    const book = makeBook({ title: 'С картинкой' });
    saveBookToStorage(book);
    await putAsset(asset(book.id));

    const json = exportBookBackupJson(book, { assets: await collectBookAssets([book]) });
    expect(json).toContain('"assets"');
    expect(json).toContain('asset-1');

    const result = importBookJson(json);
    expect(result.success).toBe(true);

    // Импорт существующей книги создаёт копию с новым id — вложение должно
    // переехать вместе с ней.
    const copy = getBookList().find(meta => meta.id !== book.id);
    expect(copy).toBeTruthy();
    await flushMemoryCache();
    const restored = await listAssets(copy!.id);
    expect(restored.map(item => item.id)).toContain('asset-1');
  });

  it('не приклеивает вложение чужой книги к существующей с тем же id', async () => {
    const existing = makeBook({ title: 'Существующая книга' });
    saveBookToStorage(existing);
    await flushMemoryCache();

    // Бэкап другой книги, но вложение ссылается на id существующей.
    const incoming = makeBook({ title: 'Другая книга' });
    const json = JSON.stringify({
      format: BOOK_BACKUP_FORMAT,
      version: 1,
      exportedAt: 1,
      book: incoming,
      assets: [asset(existing.id)],
    });

    expect(importBookJson(json).success).toBe(true);
    await flushMemoryCache();
    // idMap содержит только incoming; вложение для existing не применяется.
    expect(await listAssets(existing.id)).toHaveLength(0);
  });

  it('битые вложения отбрасываются, остальные импортируются', async () => {
    const book = makeBook({ title: 'Битый набор' });
    saveBookToStorage(book);
    const json = JSON.stringify({
      format: BOOK_BACKUP_FORMAT,
      version: 1,
      exportedAt: 1,
      book,
      assets: [asset(book.id), { id: 'broken' }],
    });

    expect(importBookJson(json).success).toBe(true);
    const copy = getBookList().find(meta => meta.id !== book.id);
    await flushMemoryCache();
    const restored = await listAssets(copy!.id);
    expect(restored.map(item => item.id)).toEqual(['asset-1']);
  });
});
