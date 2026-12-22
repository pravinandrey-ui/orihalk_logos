/**
 * Запись нормализованной книги: документ раскладывается на записи и пишется
 * только то, что изменилось.
 *
 * Главная цель — правка одной главы не должна переписывать книгу целиком. Поэтому
 * решение «писать ли» принимается по дешёвым признакам:
 *
 *  - глава считается неизменной по **ссылке** и дешёвой версии полей записи
 *    (`Chapter` неизменяем: любая правка создаёт новый объект) — готовый
 *    `recordJson` берётся из кэша, `JSON.stringify` текста не повторяется;
 *  - изменившаяся запись сравнивается строкой с прошлой: пишем только её, а
 *    `historyTail` пересчитывается лишь при смене цепочки срезов — материализация
 *    патча дорогая;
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
import type { Book, Chapter, SceneVariant, VersionSnapshot } from '../../types/book';
import type { EntitiesState } from '../../types/entities';
import { bookKey } from '../storageKeys';
import { remove } from '../localStore';
import { buildChapterRecord, buildChapterShell, buildHistoryTail } from './bookRecords';
import { bookRecordKey, chapterRecordKey, snapshotRecordKey } from './recordKeys';
import {
  cacheRemoveAfterRecords,
  recordGet,
  recordRemove,
  recordRemoveScope,
  recordSet,
} from './memoryCache';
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

/**
 * Дешёвая версия записи главы: только поля, из которых она строится. Хранится
 * отдельно от самой `Chapter`, чтобы в-place правка объекта не выглядела
 * «неизменённой» при сравнении по ссылке.
 */
interface ChapterRecordVersion {
  content: string;
  wordCount: number;
  contentUpdatedAt?: number;
  historyCount?: number;
  history: VersionSnapshot[] | null;
  sceneVariants: SceneVariant[][] | null;
}

interface ChapterRecordCache {
  /** Глава, по которой посчитана запись: сравнение по ссылке дешевле JSON. */
  chapter: Chapter;
  version: ChapterRecordVersion;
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
  /** Ссылка на Библию: неизменённая запись не сериализуется заново. */
  entities: EntitiesState | null;
  chapters: Map<string, ChapterRecordCache>;
}

const caches = new Map<string, BookRecordCache>();

function historyOf(chapter: Chapter): VersionSnapshot[] | null {
  return chapter.contentHistory ?? null;
}

function versionOf(chapter: Chapter): ChapterRecordVersion {
  return {
    content: chapter.content ?? '',
    wordCount: chapter.wordCount ?? 0,
    contentUpdatedAt: chapter.contentUpdatedAt,
    historyCount: chapter.historyCount,
    history: historyOf(chapter),
    sceneVariants: chapter.sceneVariants ?? null,
  };
}

function sameVersion(a: ChapterRecordVersion, b: ChapterRecordVersion): boolean {
  return (
    a.content === b.content &&
    a.wordCount === b.wordCount &&
    a.contentUpdatedAt === b.contentUpdatedAt &&
    a.historyCount === b.historyCount &&
    a.history === b.history &&
    a.sceneVariants === b.sceneVariants
  );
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
  const version = versionOf(chapter);
  /**
   * Главный горячий путь: правка одной главы не должна сериализовать остальные.
   * Версия хранится отдельно от объекта, поэтому сравнение ловит и замену
   * главы новой ссылкой, и правку полей на месте.
   */
  const recordUnchanged = Boolean(cached && sameHistory && sameVersion(cached.version, version));
  // Полная цепочка в памяти или только «хвост»: от этого зависит, можно ли
  // удалять и перезаписывать срезы, которых в памяти нет. Полное число срезов
  // знает `historyCount` — по нему же считает дерево глав.
  const total = Math.max(chapter.historyCount ?? 0, cached?.snapshotCount ?? 0, chain.length);
  const fullChain = chain.length >= total;

  if (recordUnchanged && cached && cached.chapter === chapter) {
    // Та же глава, та же версия: запись, оболочка и срезы уже посчитаны.
    return cached;
  }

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

  // Сериализуем запись только когда изменились её поля. `recordJson` из кэша
  // уже готов: повторный JSON.stringify текста главы — самая дорогая часть
  // сохранения книги с десятками глав.
  const recordJson =
    recordUnchanged && cached
      ? cached.recordJson
      : JSON.stringify(buildChapterRecord(chapter, tail));
  if (cached?.recordJson !== recordJson) {
    recordSet('chapters', chapterRecordKey(bookId, chapter.id), recordJson);
  }

  const shellJson =
    cached && cached.chapter === chapter
      ? cached.shellJson
      : JSON.stringify(buildChapterShell(chapter));

  return {
    chapter,
    version,
    shellJson,
    recordJson,
    tail,
    snapshots,
    snapshotCount: snapshots.size,
  };
}

/**
 * Запись уже лежит в хранилище и не разбирается как JSON: новая запись поверх
 * стёрла бы сырые данные, которые ещё можно восстановить вручную. Поэтому
 * сохранение книги останавливается целиком, а не пишет «пустую» главу/Библию.
 */
function assertRecordWritable(store: RecordStoreId, key: string): void {
  const raw = recordGet(store, key);
  if (raw === null) return;
  try {
    JSON.parse(raw);
  } catch {
    throw new Error(
      'Запись книги повреждена: сохранение остановлено, чтобы не потерять данные'
    );
  }
}

/**
 * Записать книгу в нормализованные записи. Вызывать только при активном кэше
 * записей (`isRecordCacheActive`): до `initStorage` драйвера ещё нет.
 */
export function writeBookRecords(book: Book): void {
  // Проверка до первой мутации: иначе частично поставленные в очередь записи
  // ушли бы на диск, даже если сохранение вернуло ошибку.
  assertRecordWritable('books', bookRecordKey(book.id));
  assertRecordWritable('entities', bookRecordKey(book.id));
  for (const chapter of book.chapters) {
    assertRecordWritable('chapters', chapterRecordKey(book.id, chapter.id));
  }

  const previous = caches.get(book.id);
  const next: BookRecordCache = {
    shellSignature: '',
    shellJson: '',
    entitiesJson: previous?.entitiesJson ?? '',
    entities: previous?.entities ?? null,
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

  // Библия меняется редко, но её могут править на месте (сжатие, миграции,
  // адресованные actions): сравнение по ссылке пропускало такую правку, и
  // запись оставалась старой. Сериализация одного объекта дешевле потери канона.
  const entitiesJson = JSON.stringify(book.entities);
  next.entitiesJson = entitiesJson;
  next.entities = book.entities;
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
