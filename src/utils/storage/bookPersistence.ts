/**
 * Запись нормализованной книги: документ раскладывается на записи и пишется
 * только то, что изменилось.
 *
 * Главная цель — правка одной главы не должна переписывать книгу целиком. Поэтому
 * решение «писать ли» принимается по дешёвым признакам:
 *
 *  - глава считается неизменной по **ссылке** на объект (`Chapter` неизменяем:
 *    любая правка создаёт новый объект) — сериализация пропускается;
 *  - запись главы сравнивается строкой с прошлой: текст сериализуется всегда
 *    (он и есть то, что пишется), а вот `historyTail` пересчитывается только при
 *    смене цепочки срезов — материализация патча дорогая;
 *  - шапка книги сравнивается **без** `updatedAt`: он меняется на каждой правке
 *    текста, и с ним запись `books` писалась бы всегда;
 *  - цепочка срезов пишется, только когда она изменилась. Если в памяти лежит
 *    лишь «хвост» цепочки (книгу не открывали в диалоге истории), неизвестные
 *    срезы не удаляются — иначе журнал терял бы старые версии.
 *
 * Формат записи среза — `{ snapshot, order }`: порядок цепочки задаёт время
 * среза, а `order` разрешает совпадение времени (срезы, записанные одной
 * операцией: миграция, откат сразу после правки).
 */
import type { Book, Chapter, VersionSnapshot } from '../../types/book';
import { bookKey } from '../storageKeys';
import { remove } from '../localStore';
import { buildChapterRecord, buildChapterShell, buildHistoryTail } from './bookRecords';
import { bookRecordKey, chapterRecordKey, snapshotRecordKey } from './recordKeys';
import { cacheRemoveAfterRecords, recordRemove, recordRemoveScope, recordSet } from './memoryCache';
import type { RecordStoreId } from './types';

/**
 * Скрытые записи книги — область удаляется диапазоном, без перебора ключей.
 * `assets` здесь потому, что вложения — часть книги: удалённая книга не должна
 * оставлять за собой картинки-сироты в хранилище.
 */
const BOOK_SCOPES: readonly RecordStoreId[] = [
  'books',
  'chapters',
  'entities',
  'snapshots',
  'assets',
];

interface ChapterRecordCache {
  /** Глава, по которой посчитана запись: сравнение по ссылке дешевле JSON. */
  chapter: Chapter;
  shellJson: string;
  recordJson: string;
  tail: VersionSnapshot | null;
  /** id среза → сериализованный срез. */
  snapshots: Map<string, string>;
  /** Сколько срезов было в цепочке, когда её писали (для проверки полноты). */
  snapshotCount: number;
}

interface BookRecordCache {
  /** Подпись шапки без `updatedAt`: по ней решается, писать ли запись `books`. */
  shellSignature: string;
  shellJson: string;
  entitiesJson: string;
  chapters: Map<string, ChapterRecordCache>;
}

const caches = new Map<string, BookRecordCache>();

function historyOf(chapter: Chapter): VersionSnapshot[] | null {
  return chapter.contentHistory ?? null;
}

/**
 * JSON шапки книги: оболочки глав подставляются готовыми строками, поэтому
 * неизменные главы не сериализуются повторно.
 */
function buildShellJson(book: Book, chapterShells: string[], withStamp: boolean): string {
  const { chapters: _chapters, entities: _entities, updatedAt, ...rest } = book;
  const base = JSON.stringify(rest);
  const stamp = withStamp && typeof updatedAt === 'number' ? `,"updatedAt":${updatedAt}` : '';
  return `${base.slice(0, -1)}${stamp},"chapters":[${chapterShells.join(',')}]}`;
}

/** Синхронизация записей одной главы: текст, срез-хвост и цепочка срезов. */
function syncChapter(
  bookId: string,
  chapter: Chapter,
  cached: ChapterRecordCache | undefined
): ChapterRecordCache {
  const chain = chapter.contentHistory ?? [];
  const sameHistory = cached ? historyOf(cached.chapter) === historyOf(chapter) : false;
  // Полная цепочка в памяти или только «хвост»: от этого зависит, можно ли
  // удалять и перезаписывать срезы, которых в памяти нет. Полное число срезов
  // знает `historyCount` — по нему же считает дерево глав.
  const total = Math.max(chapter.historyCount ?? 0, cached?.snapshotCount ?? 0, chain.length);
  const fullChain = chain.length >= total;

  let tail: VersionSnapshot | null;
  if (cached && sameHistory) {
    tail = cached.tail;
  } else {
    tail = buildHistoryTail(chapter);
  }

  const snapshots = new Map<string, string>(cached?.snapshots ?? []);
  if (!sameHistory) {
    const present = new Set<string>();
    chain.forEach((snapshot, order) => {
      present.add(snapshot.id);
      const value = JSON.stringify({ snapshot, order });
      const known = snapshots.get(snapshot.id);
      // Неизвестный срез дописываем всегда, известный — только когда цепочка
      // полная: у «хвоста» индекс в памяти другой, и перезапись сдвинула бы
      // порядок срезов с одинаковым временем.
      if (known === undefined || (fullChain && known !== value)) {
        recordSet('snapshots', snapshotRecordKey(bookId, chapter.id, snapshot.id), value);
        snapshots.set(snapshot.id, value);
      }
    });
    if (fullChain && cached) {
      for (const id of cached.snapshots.keys()) {
        if (present.has(id)) continue;
        recordRemove('snapshots', snapshotRecordKey(bookId, chapter.id, id));
        snapshots.delete(id);
      }
    }
  }

  const recordJson = JSON.stringify(buildChapterRecord(chapter, tail));
  if (cached?.recordJson !== recordJson) {
    recordSet('chapters', chapterRecordKey(bookId, chapter.id), recordJson);
  }

  const shellJson =
    cached && cached.chapter === chapter
      ? cached.shellJson
      : JSON.stringify(buildChapterShell(chapter));

  return {
    chapter,
    shellJson,
    recordJson,
    tail,
    snapshots,
    snapshotCount: snapshots.size,
  };
}

/**
 * Записать книгу в нормализованные записи. Вызывать только при активном кэше
 * записей (`isRecordCacheActive`): до `initStorage` драйвера ещё нет.
 */
export function writeBookRecords(book: Book): void {
  const previous = caches.get(book.id);
  const next: BookRecordCache = {
    shellSignature: '',
    shellJson: '',
    entitiesJson: previous?.entitiesJson ?? '',
    chapters: new Map(),
  };

  const shells: string[] = [];
  for (const chapter of book.chapters) {
    const entry = syncChapter(book.id, chapter, previous?.chapters.get(chapter.id));
    shells.push(entry.shellJson);
    next.chapters.set(chapter.id, entry);
  }

  // Удалённые главы: запись главы и весь диапазон её срезов.
  if (previous) {
    for (const chapterId of previous.chapters.keys()) {
      if (next.chapters.has(chapterId)) continue;
      recordRemove('chapters', chapterRecordKey(book.id, chapterId));
      recordRemoveScope('snapshots', chapterRecordKey(book.id, chapterId));
    }
  }

  const shellSignature = buildShellJson(book, shells, false);
  next.shellSignature = shellSignature;
  if (previous?.shellSignature === shellSignature) {
    next.shellJson = previous.shellJson;
  } else {
    next.shellJson = buildShellJson(book, shells, true);
    recordSet('books', bookRecordKey(book.id), next.shellJson);
  }

  const entitiesJson = JSON.stringify(book.entities);
  next.entitiesJson = entitiesJson;
  if (previous?.entitiesJson !== entitiesJson) {
    recordSet('entities', bookRecordKey(book.id), entitiesJson);
  }

  // Старый монолитный документ больше не нужен: иначе следующий boot снова
  // разложил бы его на записи и затёр более свежие данные. Удаляем его только
  // после успешной записи записей — иначе сбой/закрытие вкладки оставит книгу
  // без обеих копий.
  forgetLegacyBookKey(book.id);

  caches.set(book.id, next);
}

/** Удалить книгу целиком: записи всех stores — диапазоном по id книги. */
export function removeBookRecords(bookId: string): void {
  caches.delete(bookId);
  for (const store of BOOK_SCOPES) recordRemoveScope(store, bookId);
  forgetLegacyBookKey(bookId);
}

/**
 * Удаление устаревшего монолита. При активном кэше — после успешной записи
 * записей; без кэша (тесты, ранний код) — сразу.
 */
function forgetLegacyBookKey(bookId: string): void {
  const key = bookKey(bookId);
  if (!cacheRemoveAfterRecords(key)) remove(key);
}

/** Сброс кэша сравнения (между сессиями и в тестах). */
export function resetBookRecordCache(): void {
  caches.clear();
}
