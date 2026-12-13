import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setJSON, setString } from '../localStore';
import { STORAGE_KEYS } from '../storageKeys';
import { keyBytes, storageBreakdown } from '../storage/storageBreakdown';
import { stubWebStorage } from '../../test/helpers/storage';
import type { BookMetadata } from '../../types/book';

/**
 * Разбивка объёма хранилища.
 *
 * Два обещания: (1) группы покрывают все наши ключи, и их сумма равна общему
 * объёму — иначе индикатор и разбивка показывали бы разные цифры; (2) черновик
 * мастера не считается книгой: именно его автор чаще всего и хочет убрать.
 */

beforeEach(() => {
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Минимальная запись индекса: для группировки достаточно id и признака черновика. */
function meta(id: string, draft: boolean): BookMetadata {
  return {
    id,
    title: draft ? 'Черновик' : 'Книга',
    ...(draft ? { wizardDraft: { step: 1, savedAt: 1 } } : {}),
  } as unknown as BookMetadata;
}

describe('storageBreakdown', () => {
  it('на пустом хранилище все группы нулевые, но список полный', () => {
    const groups = storageBreakdown();
    expect(groups.map(group => group.id)).toEqual([
      'books',
      'drafts',
      'agents',
      'stats',
      'settings',
      'other',
    ]);
    expect(groups.every(group => group.bytes === 0)).toBe(true);
  });

  it('раскладывает ключи по группам и считает байты той же формулой', () => {
    setString(STORAGE_KEYS.settings, '{"a":1}');
    setString(STORAGE_KEYS.agents, '{"agent":true}');
    setString(STORAGE_KEYS.apiStats, '[]');
    setJSON(STORAGE_KEYS.booksIndex, [meta('book-1', false), meta('draft-1', true)]);
    setString(`${STORAGE_KEYS.bookPrefix}book-1`, 'текст книги');
    setString(`${STORAGE_KEYS.bookPrefix}draft-1`, 'текст черновика');

    const byId = new Map(storageBreakdown().map(group => [group.id, group]));

    expect(byId.get('settings')!.keys.map(entry => entry.key)).toContain(STORAGE_KEYS.settings);
    expect(byId.get('agents')!.keys.map(entry => entry.key)).toEqual([STORAGE_KEYS.agents]);
    expect(byId.get('stats')!.keys.map(entry => entry.key)).toEqual([STORAGE_KEYS.apiStats]);

    // Индекс и готовая книга — в «Книгах», черновик мастера — в «Черновиках».
    const bookKeys = byId.get('books')!.keys.map(entry => entry.key);
    expect(bookKeys).toContain(STORAGE_KEYS.booksIndex);
    expect(bookKeys).toContain(`${STORAGE_KEYS.bookPrefix}book-1`);
    expect(bookKeys).not.toContain(`${STORAGE_KEYS.bookPrefix}draft-1`);
    expect(byId.get('drafts')!.keys.map(entry => entry.key)).toEqual([
      `${STORAGE_KEYS.bookPrefix}draft-1`,
    ]);

    // Байты записи — `(ключ + значение) * 2`, как в `cacheSizeBytes`.
    const draftEntry = byId.get('drafts')!.keys[0];
    expect(draftEntry.bytes).toBe(keyBytes(draftEntry.key, 'текст черновика'));
  });

  it('сумма групп сходится с суммой записей приложения', () => {
    setString(STORAGE_KEYS.settings, 'x'.repeat(100));
    setString(`${STORAGE_KEYS.bookPrefix}book-2`, 'y'.repeat(200));
    setString('совсем-чужой-ключ', 'z'.repeat(10));

    const groups = storageBreakdown();
    const total = groups.reduce((sum, group) => sum + group.bytes, 0);

    expect(total).toBe(
      keyBytes(STORAGE_KEYS.settings, 'x'.repeat(100)) +
        keyBytes(`${STORAGE_KEYS.bookPrefix}book-2`, 'y'.repeat(200)) +
        keyBytes('совсем-чужой-ключ', 'z'.repeat(10))
    );
    // Незнакомый ключ не теряется: он попадает в «Прочее», а не исчезает.
    expect(groups.find(group => group.id === 'other')!.bytes).toBeGreaterThan(0);
  });
});
