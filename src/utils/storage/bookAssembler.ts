/**
 * Сборка книги из нормализованных записей.
 *
 * Читается **синхронно** из in-memory кэша (`docs/STORAGE.md`: после
 * `initStorage()` приложение не ждёт диск). Результат мемоизируется по печати
 * состояния записей (`getRecordStamp`): пока записи не менялись, повторный
 * `getBookById` возвращает тот же объект.
 *
 * Полный журнал версий здесь **не** читается: в документ попадает только
 * «хвост» цепочки, остальное диалог истории тянет лениво (`snapshotStore`).
 */
import type { Book } from '../../types/book';
import type { EntitiesState } from '../../types/entities';
import { recordGet, recordScopeEntries, getRecordStamp } from './memoryCache';
import { bookRecordKey, decodeRecordKey } from './recordKeys';
import { assembleBookFromRecords, type BookShell, type ChapterRecord } from './bookRecords';

let cachedStamp = -1;
const cache = new Map<string, Book>();

function assembledFromCache(bookId: string): Book | null {
  const stamp = getRecordStamp();
  if (stamp !== cachedStamp) {
    cache.clear();
    cachedStamp = stamp;
  }
  return cache.get(bookId) ?? null;
}

/** Собрать книгу из кэша записей; `null` — шапки книги нет. */
export function assembleBook(bookId: string): Book | null {
  const cached = assembledFromCache(bookId);
  if (cached) return cached;

  const shellRaw = recordGet('books', bookRecordKey(bookId));
  if (shellRaw === null) return null;

  let shell: BookShell;
  try {
    shell = JSON.parse(shellRaw) as BookShell;
  } catch {
    return null;
  }

  const chapterRecords = new Map<string, ChapterRecord>();
  for (const entry of recordScopeEntries('chapters', bookId)) {
    const parts = decodeRecordKey(entry.key);
    const chapterId = parts[1];
    if (!chapterId) continue;
    try {
      chapterRecords.set(chapterId, JSON.parse(entry.value) as ChapterRecord);
    } catch {
      /* битая запись главы не должна ронять открытие книги */
    }
  }

  let entities: EntitiesState | null = null;
  const entitiesRaw = recordGet('entities', bookId);
  if (entitiesRaw !== null) {
    try {
      entities = JSON.parse(entitiesRaw) as EntitiesState;
    } catch {
      entities = null;
    }
  }

  const book = assembleBookFromRecords(shell, chapterRecords, entities);
  cache.set(bookId, book);
  return book;
}

/** Сбросить мемоизацию (после записи/удаления книги или в тестах). */
export function invalidateAssembledBook(bookId?: string): void {
  if (bookId === undefined) cache.clear();
  else cache.delete(bookId);
}
