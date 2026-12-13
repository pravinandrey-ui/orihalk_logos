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
 *
 * Отличие от прежнего поведения: «записи нет» и «запись есть, но не
 * разобралась» больше не одно и то же. Битая запись главы/Библии не подменяется
 * пустым значением (иначе следующее сохранение записало бы пустоту поверх
 * сырых данных) — книга не отдаётся как нормальная, а сырое значение
 * остаётся в хранилище.
 */
import type { Book } from '../../types/book';
import type { EntitiesState } from '../../types/entities';
import { recordGet, recordScopeEntries, recordScopeHas, getRecordStamp } from './memoryCache';
import { bookRecordKey, decodeRecordKey } from './recordKeys';
import { assembleBookFromRecords, type BookShell, type ChapterRecord } from './bookRecords';
import type { RecordStoreId } from './types';

/**
 * Запись книги, которую не удалось разобрать. `raw` хранится для диагностики и
 * восстановления: перезаписывать её нельзя, пока автор не решит её судьбу.
 */
export interface BookAssembleIssue {
  store: RecordStoreId;
  key: string;
  raw: string;
}

let cachedStamp = -1;
const cache = new Map<string, Book>();
/** Повреждённые записи последней сборки по книге. */
const issues = new Map<string, BookAssembleIssue[]>();

function assembledFromCache(bookId: string): Book | null {
  const stamp = getRecordStamp();
  if (stamp !== cachedStamp) {
    cache.clear();
    cachedStamp = stamp;
  }
  return cache.get(bookId) ?? null;
}

function noteIssue(bookId: string, store: RecordStoreId, key: string, raw: string): void {
  const list = issues.get(bookId) ?? [];
  list.push({ store, key, raw });
  issues.set(bookId, list);
}

/** Повреждённые записи последней сборки: пусто — книга разобралась целиком. */
export function getBookAssembleIssues(bookId: string): readonly BookAssembleIssue[] {
  return issues.get(bookId) ?? [];
}

/**
 * Есть ли у книги записи, которые не разобрались. Путь записи обязан проверить
 * это до сохранения: иначе частичная книга затрёт сырые данные.
 */
export function isBookAssembleCorrupt(bookId: string): boolean {
  return (issues.get(bookId)?.length ?? 0) > 0;
}

/**
 * Есть ли у книги хоть одна запись в любом store.
 *
 * Ответ на вопрос «можно ли читать старый монолит»: если записи уже начали
 * писаться, а шапка отсутствует/бита, книга не должна «воскреснуть» из
 * устаревшего `book_<id>` — иначе он перезапишет свежие правки глав.
 */
export function hasBookRecords(bookId: string): boolean {
  const stores = ['books', 'chapters', 'entities', 'snapshots', 'assets'] as const;
  return stores.some(store => recordScopeHas(store, bookId));
}

/** Собрать книгу из кэша записей; `null` — шапки книги нет или она повреждена. */
export function assembleBook(bookId: string): Book | null {
  const cached = assembledFromCache(bookId);
  if (cached) return cached;

  // Каждая сборка начинает проверку заново: старая отметка о повреждении не
  // должна пережить починку записи.
  issues.delete(bookId);

  const shellRaw = recordGet('books', bookRecordKey(bookId));
  if (shellRaw === null) return null;

  let shell: BookShell;
  try {
    shell = JSON.parse(shellRaw) as BookShell;
  } catch {
    // Шапка есть, но не разбирается: это не «книги нет» и не повод собрать
    // пустую книгу поверх записи.
    noteIssue(bookId, 'books', bookRecordKey(bookId), shellRaw);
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
      // Битая запись главы: не подменяем её пустым текстом и помечаем книгу
      // повреждённой. Сырое значение остаётся в кэше/на диске.
      noteIssue(bookId, 'chapters', entry.key, entry.value);
    }
  }

  let entities: EntitiesState | null = null;
  const entitiesRaw = recordGet('entities', bookId);
  if (entitiesRaw !== null) {
    try {
      entities = JSON.parse(entitiesRaw) as EntitiesState;
    } catch {
      noteIssue(bookId, 'entities', bookRecordKey(bookId), entitiesRaw);
    }
  }

  // Частичная сборка (глава с пустым текстом, пустая Библия) выглядела бы
  // целой книгой и ушла бы в следующее сохранение. Поэтому при повреждении
  // книгу не отдаём вовсе.
  if (isBookAssembleCorrupt(bookId)) return null;

  const book = assembleBookFromRecords(shell, chapterRecords, entities);
  cache.set(bookId, book);
  return book;
}

/** Сбросить мемоизацию (после записи/удаления книги или в тестах). */
export function invalidateAssembledBook(bookId?: string): void {
  if (bookId === undefined) {
    cache.clear();
    issues.clear();
  } else {
    cache.delete(bookId);
    issues.delete(bookId);
  }
}
