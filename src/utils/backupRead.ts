/**
 * Разбор готовых файлов переноса: «похоже ли это на наш конверт» и «достань
 * полезную нагрузку».
 *
 * Вынесено из `workspaceTransfer`, потому что чтение и запись — разные швы:
 * экспорт знает про сторы и настройки, а разбор файла — только про формат.
 * Типы конвертов берутся у `workspaceTransfer` как типы (стираются при сборке),
 * поэтому рантайм-цикла между модулями нет.
 */
import type { Book } from '../types/book';
import type { AgentConfig } from '../types/agent';
import type { BookAsset } from '../types/cover';
import { RECORD_KEY_SEPARATOR } from './storage/recordKeys';
import type {
  AgentsBackup,
  AgentsBackupPayload,
  BookBackup,
  BooksBackup,
  WorkspaceBackup,
} from './workspaceTransfer';
import {
  AGENTS_BACKUP_FORMAT,
  AGENTS_BACKUP_VERSION,
  BOOKS_BACKUP_FORMAT,
  BOOKS_BACKUP_VERSION,
  BOOK_BACKUP_FORMAT,
  BOOK_BACKUP_VERSION,
  LEGACY_AGENTS_BACKUP_FORMAT,
  LEGACY_BOOKS_BACKUP_FORMAT,
  LEGACY_BOOK_BACKUP_FORMAT,
  LEGACY_WORKSPACE_BACKUP_FORMAT,
  WORKSPACE_BACKUP_FORMAT,
  WORKSPACE_BACKUP_VERSION,
  isBackupFormat,
  isSupportedBackupVersion,
} from './backupFormats';
import { hasValidChapters } from './bookJsonTransfer';

export function isWorkspaceBackup(value: unknown): value is WorkspaceBackup {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<WorkspaceBackup>;
  return (
    isBackupFormat(v.format, WORKSPACE_BACKUP_FORMAT, LEGACY_WORKSPACE_BACKUP_FORMAT) &&
    isSupportedBackupVersion(v.version, WORKSPACE_BACKUP_VERSION) &&
    Array.isArray(v.books) &&
    !!v.agents &&
    typeof v.agents === 'object' &&
    !!v.pipelines &&
    Array.isArray((v.pipelines as { pipelines?: unknown }).pipelines)
  );
}

/** Версионированный конверт выгрузки набора книг (`<slug>-books` или прежний). */
export function isBooksBackup(value: unknown): value is BooksBackup {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<BooksBackup>;
  return (
    isBackupFormat(v.format, BOOKS_BACKUP_FORMAT, LEGACY_BOOKS_BACKUP_FORMAT) &&
    isSupportedBackupVersion(v.version, BOOKS_BACKUP_VERSION) &&
    Array.isArray(v.books)
  );
}

/** Достаёт книги из конверта набора; `null` — файл не в этом формате. */
export function readBooksBackup(value: unknown): Book[] | null {
  return isBooksBackup(value) ? value.books : null;
}

function isBookJson(value: unknown): value is Book {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<Book>;
  return typeof v.id === 'string' && typeof v.title === 'string' && hasValidChapters(v.chapters);
}

/**
 * Книги из конверта набора, пригодные к записи.
 *
 * Один битый элемент не отменяет импорт: он отбрасывается, остальные книги
 * уезжают как есть. `null` — файл не в формате набора книг.
 */
export function readBooksPayload(value: unknown): Book[] | null {
  if (!isBooksBackup(value)) return null;
  return value.books.filter(isBookJson);
}

const ASSET_KINDS = new Set(['cover', 'cover-thumb', 'illustration', 'entity-image']);
/** Потолки недоверенного конверта: 500 вложений по 16 МБ base64. */
const MAX_BACKUP_ASSETS = 500;
const MAX_ASSET_DATA = 16 * 1024 * 1024;

/**
 * Вложения из конверта (обложки, иллюстрации). Поле аддитивное: старые бэкапы
 * его не имеют, битые элементы отбрасываются, остальное импортируется.
 *
 * Проверка строже, чем «это объект»: `kind` обязан быть известным, а id не
 * должен содержать разделитель ключей записей — иначе вложение попадёт в чужую
 * область книги и удаление области его не найдёт.
 */
export function readBackupAssets(value: unknown): BookAsset[] {
  if (!Array.isArray(value)) return [];
  const result: BookAsset[] = [];
  for (const asset of value.slice(0, MAX_BACKUP_ASSETS)) {
    if (!asset || typeof asset !== 'object') continue;
    const a = asset as Partial<BookAsset>;
    if (
      typeof a.id !== 'string' ||
      !a.id.trim() ||
      a.id.includes(RECORD_KEY_SEPARATOR) ||
      typeof a.bookId !== 'string' ||
      !a.bookId.trim() ||
      a.bookId.includes(RECORD_KEY_SEPARATOR) ||
      typeof a.data !== 'string' ||
      a.data.length > MAX_ASSET_DATA ||
      typeof a.kind !== 'string' ||
      !ASSET_KINDS.has(a.kind) ||
      typeof a.mime !== 'string' ||
      typeof a.width !== 'number' ||
      typeof a.height !== 'number' ||
      typeof a.sizeBytes !== 'number' ||
      typeof a.createdAt !== 'number'
    ) {
      continue;
    }
    result.push(a as BookAsset);
  }
  return result;
}

/** Версионированный конверт выгрузки книги. */
export function isBookBackup(value: unknown): value is BookBackup {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<BookBackup>;
  return (
    isBackupFormat(v.format, BOOK_BACKUP_FORMAT, LEGACY_BOOK_BACKUP_FORMAT) &&
    isSupportedBackupVersion(v.version, BOOK_BACKUP_VERSION) &&
    isBookJson(v.book)
  );
}

/**
 * Похоже ли значение на конфиги агентов: плоский список (бэкап v1) или карта
 * наборов (`{ base, collection }`). Обе формы принимаются — иначе старые бэкапы
 * «протухли» бы после появления наборов промптов.
 */
function isAgentsPayload(value: unknown): boolean {
  if (isAgentConfigMap(value)) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return isAgentConfigMap(record.base) || isAgentConfigMap(record.collection);
}

/** Версионированный конверт выгрузки промптов агентов. */
export function isAgentsBackup(value: unknown): value is AgentsBackup {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<AgentsBackup>;
  return (
    isBackupFormat(v.format, AGENTS_BACKUP_FORMAT, LEGACY_AGENTS_BACKUP_FORMAT) &&
    isSupportedBackupVersion(v.version, AGENTS_BACKUP_VERSION) &&
    isAgentsPayload(v.agents)
  );
}

/** Достаёт книгу из конверта выгрузки; `null` — файл не в формате книги. */
export function readBookBackup(value: unknown): Book | null {
  if (isBookBackup(value)) return value.book;
  return isBookJson(value) ? value : null;
}

/**
 * Достаёт промпты агентов из конверта; `null` — файл не похож на промпты агентов.
 *
 * Поддерживаются оба формата: новый (`{ base, collection }` — конфиги по наборам)
 * и прежний плоский список агентов (он читается как базовый набор).
 */
export function readAgentsBackup(value: unknown): AgentsBackupPayload | null {
  if (isAgentsBackup(value)) return value.agents;
  if (isAgentConfigMap(value)) return value as Record<string, AgentConfig>;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (isAgentConfigMap(record.base) || isAgentConfigMap(record.collection)) {
      return record as AgentsBackupPayload;
    }
  }
  return null;
}

/** Плоский список конфигов агентов (формат бэкапа v1). */
function isAgentConfigMap(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value as Record<string, unknown>).filter(([key]) => key !== '__meta');
  if (entries.length === 0) return false;
  return entries.some(
    ([, cfg]) =>
      !!cfg && typeof cfg === 'object' && typeof (cfg as AgentConfig).systemPrompt === 'string'
  );
}
