import { describe, it, expect, afterEach, vi } from 'vitest';
import { importLocalStorage, readLocalEntries } from '../../storage/localStorageImport';
import { STORAGE_KEYS, bookKey } from '../../storageKeys';
import { BRAND } from '../../brand';
import { makeFakeDriver } from './fakeDriver';
import { stubWebStorage } from '../../../test/helpers/storage';

/**
 * Первый запуск на новом бэкенде: записи приложения из localStorage.
 *
 * Это не миграция формата — «ключ → ключ», без разбора значений. Проверяем ровно
 * три обещания: свои ключи, чужое не трогаем, повторный запуск ничего не делает.
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('readLocalEntries', () => {
  it('берёт только свои ключи: префикс бренда и документы книг', () => {
    stubWebStorage({
      [STORAGE_KEYS.theme]: 'dark',
      [bookKey('b1')]: '{"id":"b1"}',
      'other-app-key': 'чужое',
      'ai_author_api_settings': '{"defaultProvider":"openai"}',
      [STORAGE_KEYS.storageMeta]: '{"migratedAt":1}',
    });

    const keys = readLocalEntries().map(entry => entry.key);

    expect(keys).toContain(STORAGE_KEYS.theme);
    expect(keys).toContain(bookKey('b1'));
    expect(keys).not.toContain('other-app-key');
    // Ключи прежнего бренда не переносятся: путь такой книги — импорт из файла.
    expect(keys).not.toContain('ai_author_api_settings');
    // Служебный флаг самого хранилища не считается данными приложения.
    expect(keys).not.toContain(STORAGE_KEYS.storageMeta);
  });

  it('без localStorage возвращает пустой список', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(readLocalEntries()).toEqual([]);
  });
});

describe('importLocalStorage', () => {
  it('переносит записи в драйвер и ставит флаг', async () => {
    stubWebStorage({ [STORAGE_KEYS.theme]: 'dark', [bookKey('b1')]: '{"id":"b1"}' });
    const driver = makeFakeDriver();

    const outcome = await importLocalStorage(driver);

    expect(outcome.migrated).toBe(true);
    expect(outcome.keys).toBe(2);
    expect(await driver.get(STORAGE_KEYS.theme)).toBe('dark');
    expect(await driver.get(bookKey('b1'))).toBe('{"id":"b1"}');
    expect(await driver.get(STORAGE_KEYS.storageMeta)).toContain('migratedAt');
    // localStorage остаётся страховкой — ничего не удаляем.
    expect(localStorage.getItem(STORAGE_KEYS.theme)).toBe('dark');
  });

  it('повторный запуск ничего не делает', async () => {
    stubWebStorage({ [STORAGE_KEYS.theme]: 'dark' });
    const driver = makeFakeDriver();

    await importLocalStorage(driver);
    const writes = driver.writes.length;
    const second = await importLocalStorage(driver);

    expect(second.migrated).toBe(false);
    expect(driver.writes.length).toBe(writes);
  });

  it('существующие записи драйвера не перетираются', async () => {
    stubWebStorage({ [STORAGE_KEYS.theme]: 'свежее-не-бывает' });
    const driver = makeFakeDriver();
    await driver.setMany([{ key: STORAGE_KEYS.theme, value: 'dark' }]);

    const outcome = await importLocalStorage(driver);

    expect(outcome.migrated).toBe(false);
    expect(await driver.get(STORAGE_KEYS.theme)).toBe('dark');
  });

  it('на localStorage-драйвере переноса нет: данные уже там', async () => {
    stubWebStorage({ [STORAGE_KEYS.theme]: 'dark' });
    const driver = makeFakeDriver('localstorage');

    expect(await importLocalStorage(driver)).toEqual({ migrated: false, keys: 0 });
    expect(driver.writes).toEqual([]);
  });

  it('чужие ключи не переносит даже при пустом драйвере', async () => {
    stubWebStorage({ 'other-app-key': 'чужое' });
    const driver = makeFakeDriver();

    const outcome = await importLocalStorage(driver);

    expect(outcome).toEqual({ migrated: false, keys: 0 });
    expect(await driver.get('other-app-key')).toBeNull();
  });

  it('имя бренда в реестре совпадает с началом собственных ключей', () => {
    // Страховка от смены префикса: иначе перенос перестанет видеть свои записи.
    expect(STORAGE_KEYS.theme.startsWith(BRAND.keyPrefix)).toBe(true);
  });
});
