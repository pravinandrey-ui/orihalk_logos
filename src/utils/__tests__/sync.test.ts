import { describe, it, expect, beforeEach } from 'vitest';
import type { Book } from '../../types/book';
import {
  clearBookDeletionForSync,
  clearLocalBookDeletion,
  markBookDeletedForSync,
  planBookSync,
  parseSyncBookFile,
  parseSyncPackage,
  readSyncState,
  resolveSyncBookIds,
  serializeSyncBook,
  serializeSyncPackage,
  syncBookFileName,
  syncFingerprint,
  toSyncBookFile,
} from '../sync';
import { folderSyncAdapter } from '../syncFolder';
import type { MirrorDirHandle } from '../storage/mirrorTypes';
import { stubWebStorage } from '../../test/helpers/storage';

function book(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Книга',
    genre: 'Проза',
    synopsis: '',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [
      {
        id: 'c1',
        number: 1,
        title: 'Глава 1',
        plan: '',
        content: 'Текст',
        entitiesChanged: [],
        contentHistory: [],
        wordCount: 1,
      },
    ],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  } as Book;
}

describe('sync', () => {
  beforeEach(() => {
    stubWebStorage();
  });

  it('собирает и читает ручной пакет синхронизации', () => {
    const file = toSyncBookFile(book(), 'device-1', 100);
    const parsed = parseSyncPackage(serializeSyncPackage([file], 'device-1'));
    expect(parsed?.books).toHaveLength(1);
    expect(parsed?.books[0].bookId).toBe('book-1');
    expect(parseSyncPackage('{"format":"other"}')).toBeNull();
  });

  it('отпечаток не зависит от updatedAt и дневной бухгалтерии', () => {
    const a = book({ updatedAt: 1 });
    const b = book({
      updatedAt: 99,
      dailyProgress: { day: '2026-12-16', startChars: 1, chapterStartChars: { c1: 1 } },
      dailyHistory: { '2026-12-15': 1200 },
      dailyChapterHistory: { '2026-12-15': { c1: 1200 } },
    });
    expect(syncFingerprint(a)).toBe(syncFingerprint(b));
    expect(syncFingerprint(book({ title: 'Другая' }))).not.toBe(syncFingerprint(a));
  });

  it('чтение файла синхронизации различает отсутствие, ошибку и содержимое', async () => {
    const folder = (getFileHandle: () => Promise<unknown>) =>
      folderSyncAdapter({
        name: 'sync',
        kind: 'directory',
        getDirectoryHandle: async () => {
          throw new Error('not used');
        },
        getFileHandle,
      } as unknown as MirrorDirHandle);
    await expect(
      folder(
        async () => {
          throw Object.assign(new Error('нет файла'), { name: 'NotFoundError' });
        }
      ).read('book.json')
    ).resolves.toEqual({ status: 'missing' });
    const denied = await folder(async () => {
      throw Object.assign(new Error('нет доступа'), { name: 'NotAllowedError' });
    }).read('book.json');
    expect(denied).toEqual({ status: 'error', message: 'нет доступа' });
    await expect(
      folder(async () => ({ getFile: async () => ({ text: async () => '{"ok":true}' }) })).read(
        'book.json'
      )
    ).resolves.toEqual({ status: 'ok', content: '{"ok":true}' });
    const unreadable = await folder(async () => ({})).read('book.json');
    expect(unreadable.status).toBe('error');
  });

  it('сериализует и читает файл книги', () => {
    const raw = serializeSyncBook(book(), 'device-1', 100);
    const parsed = parseSyncBookFile(raw);
    expect(parsed?.deviceId).toBe('device-1');
    expect(parsed?.book.id).toBe('book-1');
    expect(parsed?.fingerprint).toBe(syncFingerprint(book()));
  });

  it('сохраняет авторские заметки и заметки для ИИ при обмене', () => {
    const source = book({
      chapters: [
        {
          ...book().chapters[0],
          reviewComments: [
            {
              id: 'n1',
              quote: 'Текст',
              start: 0,
              end: 5,
              severity: 'P2',
              status: 'open',
              source: 'author',
              text: 'Авторская заметка',
              createdAt: 10,
            },
          ],
          styleFeedback: {
            marks: [],
            notes: [{ id: 'ai1', text: 'Заметка для ИИ', quote: 'Текст', createdAt: 11 }],
          },
        },
      ],
    });
    const raw = serializeSyncBook(source, 'device-1', 100);
    const parsed = parseSyncBookFile(raw);
    expect(parsed?.book.chapters[0].reviewComments?.[0].text).toBe('Авторская заметка');
    expect(parsed?.book.chapters[0].styleFeedback?.notes[0].text).toBe('Заметка для ИИ');
  });

  it('первый обмен отправляет локальную книгу в папку', () => {
    expect(planBookSync(book(), null).action).toBe('push');
  });

  it('изменилась только одна сторона — она и побеждает', () => {
    const local = book({ title: 'Локальная' });
    const remoteBook = book({ title: 'Удалённая' });
    const remote = parseSyncBookFile(serializeSyncBook(remoteBook, 'device-2'))!;
    const localFp = syncFingerprint(local);
    const remoteFp = syncFingerprint(remoteBook);

    expect(planBookSync(local, remote, remoteFp).action).toBe('push');
    expect(planBookSync(remoteBook, remote, localFp).action).toBe('none');
    // Локальная не менялась (совпадает с базой), удалённая изменилась.
    const changedRemote = parseSyncBookFile(serializeSyncBook(remoteBook, 'device-2'))!;
    expect(planBookSync(book(), changedRemote, syncFingerprint(book())).action).toBe('pull');
    expect(localFp).not.toBe(remoteFp);
  });

  it('обе стороны изменились по-разному — конфликт без перезаписи', () => {
    const local = book({ title: 'Моя' });
    const remoteBook = book({ title: 'Чужая' });
    const remote = parseSyncBookFile(serializeSyncBook(remoteBook, 'device-2'))!;
    expect(planBookSync(local, remote, 'старый-отпечаток').action).toBe('conflict');
  });

  it('даёт безопасное имя файла по id книги', () => {
    expect(syncBookFileName('book/1')).toBe('orihalc-sync-book-book_1.json');
  });

  it('выбор книг для синхронизации не тянет удалённые id и понимает «все»', () => {
    expect(resolveSyncBookIds({ bookIds: 'all' }, ['b1', 'b2'])).toEqual(['b1', 'b2']);
    expect(resolveSyncBookIds({ bookIds: ['b2', 'gone', 'b1'] }, ['b1', 'b2'])).toEqual([
      'b2',
      'b1',
    ]);
    expect(resolveSyncBookIds({ bookIds: ['gone'] }, ['b1'])).toEqual([]);
  });

  it('не сериализует локальную дневную бухгалтерию и вырезает её из старых файлов', () => {
    const source = book({
      dailyProgress: { day: '2026-12-16', startChars: 100, chapterStartChars: { c1: 5 } },
      dailyHistory: { '2026-12-15': 500 },
      dailyChapterHistory: { '2026-12-15': { c1: 500 } },
    });
    const file = toSyncBookFile(source, 'device-1', 100);
    expect(file.book.dailyProgress).toBeUndefined();
    expect(file.book.dailyHistory).toBeUndefined();
    expect(file.book.dailyChapterHistory).toBeUndefined();
    expect(file.fingerprint).toBe(syncFingerprint(source));

    const old = JSON.parse(serializeSyncBook(book(), 'device-1', 100)) as Record<string, unknown>;
    (old.book as Record<string, unknown>).dailyHistory = { '2026-12-15': 999 };
    const parsed = parseSyncBookFile(JSON.stringify(old));
    expect(parsed?.book.dailyHistory).toBeUndefined();
  });

  it('отвергает файл синхронизации с книгой без обязательных частей', () => {
    const base = toSyncBookFile(book(), 'device-1', 100) as unknown as {
      book: Record<string, unknown>;
    };
    const broken = JSON.parse(JSON.stringify(base));
    delete broken.book.chapters;
    expect(parseSyncBookFile(JSON.stringify(broken))).toBeNull();

    const noEntities = JSON.parse(JSON.stringify(base));
    delete noEntities.book.entities;
    expect(parseSyncBookFile(JSON.stringify(noEntities))).toBeNull();

    const mismatch = JSON.parse(JSON.stringify(base));
    mismatch.bookId = 'other-book';
    expect(parseSyncBookFile(JSON.stringify(mismatch))).toBeNull();
  });

  it('запоминает локальное удаление и снимает его явным возвратом', () => {
    markBookDeletedForSync('book-1');
    let state = readSyncState();
    expect(state.deleted?.['book-1']).toBeTruthy();

    clearLocalBookDeletion('book-1');
    state = readSyncState();
    expect(state.deleted?.['book-1']).toBeUndefined();

    markBookDeletedForSync('book-1');
    state = readSyncState();
    clearBookDeletionForSync(state, 'book-1');
    expect(state.deleted).toBeUndefined();
  });
});
