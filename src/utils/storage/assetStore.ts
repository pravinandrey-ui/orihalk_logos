/**
 * Ленивый store вложений: обложки, их миниатюры и иллюстрации глав.
 *
 * Устроен по образцу `snapshotStore`: байты картинок не едут в стартовый
 * пейлоад (гидратация читает только `books`/`chapters`/`entities`), а scope
 * книги поднимается по требованию. После чтения записи живут в общем
 * record-кэше (`memoryCache`), поэтому повторные обращения синхронны.
 *
 * Запись идёт **сразу в драйвер**, а не через очередь дебаунса: картинка
 * большая, и «сохраню через полсекунды» означало бы окно, в котором автор уже
 * видит иллюстрацию, а на диске её нет. Заодно ошибка квоты приходит в ответ, а
 * не в общий фоновый канал — автор получает понятный текст, что удалить.
 */
import type { BookAsset, BookAssetKind } from '../../types/cover';
import { describeStorageError } from '../storage';
import { reportError } from '../errorReporter';
import { assetRecordKey, keyInScope } from './recordKeys';
import {
  getRecordApi,
  mergeRecords,
  recordForget,
  recordGet,
  recordList,
  recordSet,
} from './memoryCache';

/** Какие scope книг уже подняты из драйвера (дёшево, живёт в памяти вкладки). */
const loadedScopes = new Set<string>();
/** Подписчики UI: новая картинка должна появиться без перезагрузки. */
const listeners = new Set<() => void>();
/** Разобранные записи: разбор base64-строки не должен повторяться на каждом рендере. */
const parsed = new Map<string, { raw: string; asset: BookAsset }>();
/** Размер LRU: на книгу редко больше десятка иллюстраций + обложка. */
const PARSE_CACHE_LIMIT = 40;

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      /* слушатель не должен ломать запись */
    }
  }
}

/** Подписка UI на изменения вложений (превью, панель иллюстраций). */
export function subscribeAssets(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function parseAsset(raw: string | null): BookAsset | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as BookAsset;
    if (!value || typeof value !== 'object') return null;
    if (typeof value.id !== 'string' || typeof value.data !== 'string') return null;
    return value;
  } catch {
    return null;
  }
}

function cacheAndGet(key: string, raw: string): BookAsset | null {
  const cached = parsed.get(key);
  if (cached && cached.raw === raw) return cached.asset;
  const asset = parseAsset(raw);
  if (!asset) return null;
  if (parsed.size >= PARSE_CACHE_LIMIT) {
    const oldest = parsed.keys().next().value;
    if (oldest !== undefined) parsed.delete(oldest);
  }
  parsed.set(key, { raw, asset });
  return asset;
}

/** Поднять scope книги из драйвера (один раз за сессию). */
async function loadScope(bookId: string): Promise<void> {
  if (loadedScopes.has(bookId)) return;
  const api = getRecordApi();
  if (api) {
    try {
      const all = await api.list('assets');
      mergeRecords({ assets: all.filter(entry => keyInScope(entry.key, bookId)) });
    } catch {
      // Не помечаем scope загруженным: иначе сбой чтения навсегда скрыл бы
      // вложения и бэкап молча выгрузился бы без картинок.
      return;
    }
  }
  loadedScopes.add(bookId);
}

/** Синхронное чтение уже поднятого вложения (после `loadScope`). */
export function cachedAsset(bookId: string, assetId: string): BookAsset | null {
  const key = assetRecordKey(bookId, assetId);
  const raw = recordGet('assets', key);
  return raw ? cacheAndGet(key, raw) : null;
}

/** Прочитать вложение: сначала из кэша scope, иначе — из драйвера. */
export async function getAsset(bookId: string, assetId: string): Promise<BookAsset | null> {
  const cached = cachedAsset(bookId, assetId);
  if (cached) return cached;
  await loadScope(bookId);
  return cachedAsset(bookId, assetId);
}

/** Все вложения книги (при необходимости с фильтром по виду). */
export async function listAssets(bookId: string, kind?: BookAssetKind): Promise<BookAsset[]> {
  await loadScope(bookId);
  const entries = recordList('assets').filter(entry => keyInScope(entry.key, bookId));
  const assets: BookAsset[] = [];
  for (const entry of entries) {
    const asset = cacheAndGet(entry.key, entry.value);
    if (!asset) continue;
    if (kind && asset.kind !== kind) continue;
    assets.push(asset);
  }
  // Новые — первыми: свежая иллюстрация должна быть сверху списка главы.
  return assets.sort((a, b) => b.createdAt - a.createdAt);
}

interface AssetWriteResult {
  ok: boolean;
  /** Понятный текст ошибки: что случилось и что делать. */
  error?: string;
}

/**
 * Записать вложение. Ошибка квоты ловится здесь: `describeStorageError` говорит
 * человеческим языком, что удалить и куда выгрузить, — вместо белой плашки.
 */
export async function putAsset(asset: BookAsset): Promise<AssetWriteResult> {
  const key = assetRecordKey(asset.bookId, asset.id);
  const value = JSON.stringify(asset);
  const api = getRecordApi();
  if (api) {
    try {
      await api.putMany('assets', [{ key, value }]);
    } catch (error) {
      return { ok: false, error: describeStorageError(error).message };
    }
    loadedScopes.add(asset.bookId);
  }
  mergeRecords({ assets: [{ key, value }] });
  notify();
  return { ok: true };
}

/**
 * Записать вложение через общую отложенную очередь, а не сразу в драйвер.
 *
 * Нужно импорту бэкапа: картинок может быть много, и ждать диск на каждую —
 * значит держать интерфейс занятым. Возвращает `false`, если кэш записей ещё не
 * активен (тогда вызывающий может решить, что делать).
 */
export function queueAsset(asset: BookAsset): boolean {
  const key = assetRecordKey(asset.bookId, asset.id);
  const value = JSON.stringify(asset);
  if (!recordSet('assets', key, value)) return false;
  loadedScopes.add(asset.bookId);
  notify();
  return true;
}

/** Удалить вложение (например, убранную обложку или сироту-иллюстрацию). */
export async function removeAsset(bookId: string, assetId: string): Promise<void> {
  const api = getRecordApi();
  const key = assetRecordKey(bookId, assetId);
  if (api) {
    try {
      await api.removeMany('assets', [key]);
    } catch (error) {
      // Удаление не критично для UI, но молчаливая ошибка оставляет сироту в
      // хранилище — след должен остаться в журнале.
      reportError(error, 'storage:asset-remove', { silent: true, quiet: true });
    }
  }
  parsed.delete(key);
  // Запись уходит из памяти сразу: `mergeRecords` только дописывает значения,
  // поэтому «удаления» у него нет — есть точечный `recordForget`.
  recordForget('assets', key);
  notify();
}
