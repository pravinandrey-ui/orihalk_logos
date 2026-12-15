import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveBookToStorage } from '../../storage';
import {
  attachDriver,
  clearPersistError,
  detachDriver,
  flushMemoryCache,
  getCacheWriteState,
  recordSet,
} from '../../storage/memoryCache';
import { chapterRecordKey } from '../../storage/recordKeys';
import { createEmulatedRecordStore } from '../../storage/recordEmulation';
import { makeFakeDriver } from './fakeDriver';
import { resolveChapterSaveState } from '../../chapterSaveState';
import { makeBook } from '../../../test/factories';

/**
 * Честный статус сохранения: редактор помечает главу «Сохранено» сразу после
 * записи в стор, но запись книги может упасть ещё до очереди драйвера —
 * например, повреждённая запись главы останавливает сохранение целиком.
 * Такой отказ обязан дойти до индикатора, иначе автор видит ложный успех.
 */

const BOOK = makeBook({ id: 'save-error-book' });

beforeEach(() => {
  clearPersistError();
  const driver = makeFakeDriver();
  attachDriver(driver, createEmulatedRecordStore(driver));
});

afterEach(() => {
  detachDriver();
});

describe('синхронная ошибка записи книги', () => {
  it('показывает «Не сохранено», а не «Сохранено»', () => {
    const chapter = BOOK.chapters[0];
    recordSet('chapters', chapterRecordKey(BOOK.id, chapter.id), '{битая запись');

    const result = saveBookToStorage(BOOK);

    expect(result.success).toBe(false);
    expect(getCacheWriteState().error).toBeTruthy();
    // Стор уже переключил редактор в «saved» — индикатор обязан перекрыть его.
    expect(resolveChapterSaveState('saved', getCacheWriteState())).toBe('error');
  });

  it('сброс ошибки возвращает индикатор к обычному состоянию', async () => {
    recordSet('chapters', chapterRecordKey(BOOK.id, BOOK.chapters[0].id), '{битая запись');
    expect(saveBookToStorage(BOOK).success).toBe(false);
    // В очереди осталась та самая запись, с которой началась проверка.
    await flushMemoryCache();

    clearPersistError();

    expect(getCacheWriteState().error).toBeNull();
    expect(resolveChapterSaveState('saved', getCacheWriteState())).toBe('saved');
  });
});
