import type { Book } from '../types/book';
import { getString, setString } from './localStore';
import { STORAGE_KEYS } from './storageKeys';
import { hasValidChapters } from './bookJsonTransfer';

export const SYNC_BOOK_FORMAT = 'orihalc-sync-book';
export const SYNC_VERSION = 1;

/** Файл книги в папке синхронизации. */
export interface SyncBookFile {
  format: typeof SYNC_BOOK_FORMAT;
  version: typeof SYNC_VERSION;
  deviceId: string;
  bookId: string;
  /** Отпечаток содержимого без служебного времени изменения. */
  fingerprint: string;
  savedAt: number;
  book: Book;
}

export interface SyncSettings {
  /** Какие книги синхронизировать; `'all'` — все. */
  bookIds: string[] | 'all';
  /** Синхронизировать ли глобальные настройки приложения. */
  includeSettings: boolean;
}

export interface SyncState {
  deviceId: string;
  /** Последний общий отпечаток по каждой книге: база для обнаружения конфликта. */
  lastSynced: Record<string, string>;
  lastSyncAt?: number;
  /**
   * Книги, удалённые на этом устройстве: файл из общей папки не воскрешает их
   * автоматически. Очищается явным импортом или появлением книги с тем же id.
   */
  deleted?: Record<string, string>;
}

export const DEFAULT_SYNC_SETTINGS: SyncSettings = {
  bookIds: 'all',
  includeSettings: false,
};

/** Стабильная строка JSON: ключи объектов сортируются, массивы сохраняют порядок. */
function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object)
    .filter(key => object[key] !== undefined)
    .sort()
    .map(key => `${JSON.stringify(key)}:${stableJson(object[key])}`)
    .join(',')}}`;
}

function hashString(value: string): string {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(index)) >>> 0;
  }
  return `${hash.toString(36)}-${value.length.toString(36)}`;
}

/**
 * Отпечаток книги для синхронизации. `updatedAt` не входит: иначе каждое
 * касание документа считалось бы изменением и рождало ложный конфликт.
 * `dailyProgress`/`dailyHistory` — тоже местная бухгалтерия дней, а не текст
 * для обмена.
 */
export function syncFingerprint(book: Book): string {
  const {
    updatedAt: _updatedAt,
    dailyProgress: _dailyProgress,
    dailyHistory: _dailyHistory,
    dailyChapterHistory: _dailyChapterHistory,
    ...rest
  } = book;
  void _updatedAt;
  void _dailyProgress;
  void _dailyHistory;
  void _dailyChapterHistory;
  return hashString(stableJson(rest));
}

/** Книга без локальной бухгалтерии дней: она не должна ехать между устройствами. */
export function stripLocalBookkeeping(book: Book): Book {
  const {
    dailyProgress: _dailyProgress,
    dailyHistory: _dailyHistory,
    dailyChapterHistory: _dailyChapterHistory,
    ...rest
  } = book;
  void _dailyProgress;
  void _dailyHistory;
  void _dailyChapterHistory;
  return rest as Book;
}

export function toSyncBookFile(book: Book, deviceId: string, now = Date.now()): SyncBookFile {
  const clean = stripLocalBookkeeping(book);
  return {
    format: SYNC_BOOK_FORMAT,
    version: SYNC_VERSION,
    deviceId,
    bookId: clean.id,
    fingerprint: syncFingerprint(clean),
    savedAt: now,
    book: clean,
  };
}

export function serializeSyncBook(book: Book, deviceId: string, now = Date.now()): string {
  return JSON.stringify(toSyncBookFile(book, deviceId, now));
}

export function parseSyncBookFile(json: string): SyncBookFile | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<SyncBookFile>;
  if (value.format !== SYNC_BOOK_FORMAT || value.version !== SYNC_VERSION) return null;
  const book = value.book as Partial<Book> | undefined;
  if (
    !book ||
    typeof book !== 'object' ||
    typeof book.id !== 'string' ||
    !book.id.trim() ||
    typeof book.title !== 'string' ||
    !hasValidChapters(book.chapters)
  ) {
    return null;
  }
  const entities = book.entities as Record<string, unknown> | undefined;
  if (
    !entities ||
    typeof entities !== 'object' ||
    !Array.isArray(entities.characters) ||
    !Array.isArray(entities.locations) ||
    !Array.isArray(entities.items) ||
    !Array.isArray(entities.plotLines)
  ) {
    return null;
  }
  const bookId = typeof value.bookId === 'string' && value.bookId ? value.bookId : book.id;
  if (bookId !== book.id) return null;
  const clean = stripLocalBookkeeping(book as Book);
  return {
    format: SYNC_BOOK_FORMAT,
    version: SYNC_VERSION,
    deviceId: typeof value.deviceId === 'string' ? value.deviceId : '',
    bookId,
    fingerprint: typeof value.fingerprint === 'string' ? value.fingerprint : syncFingerprint(clean),
    savedAt: typeof value.savedAt === 'number' ? value.savedAt : 0,
    book: clean,
  };
}

export type SyncAction = 'push' | 'pull' | 'none' | 'conflict';

export interface SyncDecision {
  action: SyncAction;
  localFingerprint: string;
  remoteFingerprint: string;
}

/**
 * Решение по одной книге: что делать с локальной и удалённой версиями.
 * Если изменилась только одна сторона — она и побеждает; если обе разошлись
 * относительно последней общей точки — конфликт, его разрешает автор.
 */
export function planBookSync(
  localBook: Book,
  remoteFile: SyncBookFile | null,
  lastSyncedFingerprint?: string
): SyncDecision {
  const localFingerprint = syncFingerprint(localBook);
  if (!remoteFile) {
    return { action: 'push', localFingerprint, remoteFingerprint: '' };
  }
  const remoteFingerprint = remoteFile.fingerprint || syncFingerprint(remoteFile.book);
  if (localFingerprint === remoteFingerprint) {
    return { action: 'none', localFingerprint, remoteFingerprint };
  }
  if (remoteFingerprint === lastSyncedFingerprint) {
    return { action: 'push', localFingerprint, remoteFingerprint };
  }
  if (localFingerprint === lastSyncedFingerprint) {
    return { action: 'pull', localFingerprint, remoteFingerprint };
  }
  return { action: 'conflict', localFingerprint, remoteFingerprint };
}

function randomDeviceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* браузер без crypto.randomUUID */
  }
  return `device-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function readSyncState(): SyncState {
  const raw = getString(STORAGE_KEYS.syncState);
  let parsed: Partial<SyncState> | null;
  try {
    parsed = raw ? (JSON.parse(raw) as Partial<SyncState>) : null;
  } catch {
    parsed = null;
  }
  const lastSynced =
    parsed?.lastSynced && typeof parsed.lastSynced === 'object' ? parsed.lastSynced : {};
  const deleted: Record<string, string> = {};
  if (parsed?.deleted && typeof parsed.deleted === 'object') {
    for (const [id, fingerprint] of Object.entries(parsed.deleted)) {
      if (typeof id === 'string' && typeof fingerprint === 'string') deleted[id] = fingerprint;
    }
  }
  const state: SyncState = {
    deviceId: parsed?.deviceId || randomDeviceId(),
    lastSynced,
    ...(typeof parsed?.lastSyncAt === 'number' ? { lastSyncAt: parsed.lastSyncAt } : {}),
    ...(Object.keys(deleted).length > 0 ? { deleted } : {}),
  };
  if (!raw || !parsed?.deviceId) writeSyncState(state);
  return state;
}

export function writeSyncState(state: SyncState): void {
  setString(STORAGE_KEYS.syncState, JSON.stringify(state));
}

/** Отметить локальное удаление книги: папка не должна молча вернуть её обратно. */
export function markBookDeletedForSync(bookId: string): void {
  if (!bookId) return;
  const state = readSyncState();
  const deleted = { ...(state.deleted ?? {}), [bookId]: state.lastSynced[bookId] ?? '*' };
  delete state.lastSynced[bookId];
  writeSyncState({ ...state, deleted });
}

/** Снять отметку локального удаления в уже прочитанном состоянии синхронизации. */
export function clearBookDeletionForSync(state: SyncState, bookId: string): void {
  if (!state.deleted?.[bookId]) return;
  const deleted = { ...state.deleted };
  delete deleted[bookId];
  if (Object.keys(deleted).length > 0) state.deleted = deleted;
  else delete state.deleted;
}

/** Снять отметку локального удаления книги (явный импорт/возврат книги). */
export function clearLocalBookDeletion(bookId: string): void {
  const state = readSyncState();
  if (!state.deleted?.[bookId]) return;
  clearBookDeletionForSync(state, bookId);
  writeSyncState(state);
}

export function readSyncSettings(): SyncSettings {
  const raw = getString(STORAGE_KEYS.syncSettings);
  if (!raw) return { ...DEFAULT_SYNC_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<SyncSettings>;
    return {
      bookIds:
        parsed.bookIds === 'all'
          ? 'all'
          : Array.isArray(parsed.bookIds)
            ? parsed.bookIds.filter((id): id is string => typeof id === 'string')
            : 'all',
      includeSettings: parsed.includeSettings === true,
    };
  } catch {
    return { ...DEFAULT_SYNC_SETTINGS };
  }
}

export function writeSyncSettings(settings: SyncSettings): void {
  setString(STORAGE_KEYS.syncSettings, JSON.stringify(settings));
}

/**
 * Какие существующие книги реально попадают в обмен.
 *
 * `'all'` означает «все, включая новые», а явный список очищается от удалённых
 * и чужих id: иначе счётчик и пакет обещали бы книги, которых уже нет.
 */
export function resolveSyncBookIds(
  settings: Pick<SyncSettings, 'bookIds'>,
  availableIds: readonly string[]
): string[] {
  if (settings.bookIds === 'all') return [...availableIds];
  const allowed = new Set(availableIds);
  return settings.bookIds.filter(id => allowed.has(id));
}

/** Имя файла книги в папке синхронизации. */
export function syncBookFileName(bookId: string): string {
  const safe = bookId.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `orihalc-sync-book-${safe}.json`;
}


export const SYNC_PACKAGE_FORMAT = 'orihalc-sync-package';
export const SYNC_PACKAGE_VERSION = 1;
/** Максимальный размер файла пакета/книги синхронизации до чтения в память. */
export const MAX_SYNC_FILE_BYTES = 64 * 1024 * 1024;

/** Ручной пакет для веб-версии и PWA: те же файлы книг, но одним контейнером. */
export interface SyncPackage {
  format: typeof SYNC_PACKAGE_FORMAT;
  version: typeof SYNC_PACKAGE_VERSION;
  deviceId: string;
  exportedAt: number;
  books: SyncBookFile[];
}

export function serializeSyncPackage(files: SyncBookFile[], deviceId: string): string {
  const pkg: SyncPackage = {
    format: SYNC_PACKAGE_FORMAT,
    version: SYNC_PACKAGE_VERSION,
    deviceId,
    exportedAt: Date.now(),
    books: files,
  };
  return JSON.stringify(pkg, null, 2);
}

export function parseSyncPackage(json: string): SyncPackage | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<SyncPackage>;
  if (value.format !== SYNC_PACKAGE_FORMAT || value.version !== SYNC_PACKAGE_VERSION) return null;
  if (!Array.isArray(value.books)) return null;
  const books: SyncBookFile[] = [];
  for (const item of value.books) {
    if (!item || typeof item !== 'object') continue;
    const file = parseSyncBookFile(JSON.stringify(item));
    if (file) books.push(file);
  }
  return {
    format: SYNC_PACKAGE_FORMAT,
    version: SYNC_PACKAGE_VERSION,
    deviceId: typeof value.deviceId === 'string' ? value.deviceId : '',
    exportedAt: typeof value.exportedAt === 'number' ? value.exportedAt : 0,
    books,
  };
}
