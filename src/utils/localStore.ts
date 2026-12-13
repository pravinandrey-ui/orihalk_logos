import {
  DOCUMENT_WRITE_DEBOUNCE_MS,
  DEFAULT_WRITE_DEBOUNCE_MS,
  cacheGet,
  cacheKeys,
  cacheRemove,
  cacheSet,
  cacheSizeBytes,
  isCacheActive,
} from './storage/memoryCache';
import { asRecord } from './jsonValue';

/**
 * Тонкий безопасный репозиторий поверх слоя хранения.
 *
 * Публичный API не изменился (`getString/getJSON/setString/…`), но источник
 * данных теперь зависит от состояния загрузки:
 *
 *  - **до `initStorage()`** (юнит-тесты, ранний код) — прямой localStorage,
 *    синхронно, как раньше;
 *  - **после `initStorage()`** — синхронный in-memory кэш, наполненный из
 *    выбранного драйвера (IndexedDB), а запись откладывается драйверу.
 *
 * Так приложение остаётся синхронным для читателей и асинхронным для персиста.
 */

/** Куда пишем: основное хранилище приложения или sessionStorage. */
type StorageTarget = 'local' | 'session';

/** Прежнее имя параметра — оставлено для обратной совместимости импортов. */
export type StorageDriver = StorageTarget;

/**
 * Шаг миграции: `migrations[n]` поднимает данные с версии `n` до `n + 1`.
 * Данные — чужой JSON прошлых сборок, поэтому `unknown`, а не `any`: каждая
 * миграция сама сужает форму (`asRecord`) и возвращает новую.
 */
type StorageMigration = (data: unknown) => unknown;

interface WriteResult {
  ok: boolean;
  /** Ошибка записи (например, переполнение квоты) — для диагностики вызывающим кодом. */
  error?: unknown;
  /** `true`, если запись принята кэшем и уйдёт в драйвер отложенно. */
  deferred?: boolean;
}

function localStore(): Storage | null {
  try {
    return localStorage ?? null;
  } catch {
    return null;
  }
}

function sessionStore(): Storage | null {
  try {
    return sessionStorage ?? null;
  } catch {
    return null;
  }
}

function resolve(target: StorageTarget): Storage | null {
  return target === 'session' ? sessionStore() : localStore();
}

/** Чтения и записи идут в кэш (после `initStorage`) или напрямую, если кэш неактивен. */
function cacheBacked(target: StorageTarget): boolean {
  return target === 'local' && isCacheActive();
}

export function getString(key: string, target: StorageTarget = 'local'): string | null {
  if (cacheBacked(target)) return cacheGet(key);
  try {
    return resolve(target)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/**
 * Запись строки с сохранением деталей ошибки (квота и т. п.).
 *
 * При активном кэше ошибку синхронно вернуть нельзя: запись уходит в драйвер
 * отложенно, а сбой сообщается через `memoryCache` (плашка «почти заполнено»).
 * Крупные значения (документы книг) дебаунсятся дольше — см. `debounceMs`.
 */
export function trySetString(
  key: string,
  value: string,
  target: StorageTarget = 'local',
  debounceMs: number = DEFAULT_WRITE_DEBOUNCE_MS
): WriteResult {
  if (cacheBacked(target)) {
    const ok = cacheSet(key, value, debounceMs);
    if (ok) return { ok: true, deferred: true };
  }
  try {
    const store = resolve(target);
    if (!store) return { ok: false, error: new Error('Storage is not available') };
    store.setItem(key, value);
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

/** @returns `true`, если значение записано (в память или в хранилище). */
export function setString(
  key: string,
  value: string,
  target: StorageTarget = 'local',
  debounceMs: number = DEFAULT_WRITE_DEBOUNCE_MS
): boolean {
  return trySetString(key, value, target, debounceMs).ok;
}

export function remove(key: string, target: StorageTarget = 'local'): void {
  if (cacheBacked(target)) {
    cacheRemove(key);
    return;
  }
  try {
    resolve(target)?.removeItem(key);
  } catch {
    /* storage недоступен — удалять нечего */
  }
}

export function getJSON<T>(key: string, target: StorageTarget = 'local'): T | null {
  const raw = getString(key, target);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** @returns `true`, если значение записано (в т. ч. при несериализуемых данных — `false`). */
export function setJSON(
  key: string,
  value: unknown,
  target: StorageTarget = 'local',
  debounceMs: number = DEFAULT_WRITE_DEBOUNCE_MS
): boolean {
  try {
    return setString(key, JSON.stringify(value), target, debounceMs);
  } catch {
    return false;
  }
}

/** Все ключи хранилища (для калькулятора квоты). */
export function keys(target: StorageTarget = 'local'): string[] {
  if (cacheBacked(target)) return cacheKeys();
  try {
    const store = resolve(target);
    if (!store) return [];
    const result: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key !== null) result.push(key);
    }
    return result;
  } catch {
    return [];
  }
}

/** Оценка занятого объёма в байтах (1 символ JS UTF-16 ≈ 2 байта). */
export function sizeBytes(target: StorageTarget = 'local'): number {
  if (cacheBacked(target)) return cacheSizeBytes();
  try {
    const store = resolve(target);
    if (!store) return 0;
    let chars = 0;
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key === null) continue;
      chars += key.length + (store.getItem(key) ?? '').length;
    }
    return chars * 2;
  } catch {
    return 0;
  }
}

/** Дебаунс записи для документов книг — экспортируется для вызывающего кода. */
export { DOCUMENT_WRITE_DEBOUNCE_MS };

interface ReadVersionedOptions {
  key: string;
  /** Версия схемы, которую пишет текущее приложение. */
  currentVersion: number;
  /** Упорядоченные миграции: `migrations[n]` поднимает данные с версии `n` до `n + 1`. */
  migrations?: Record<number, StorageMigration>;
  driver?: StorageTarget;
  /** Версия, приписываемая записи без поля `version` (по умолчанию 0). */
  legacyVersion?: number;
}

interface ReadVersionedResult<T> {
  data: T | null;
  version: number;
  /** `true`, если данные были legacy или потребовали хотя бы одного шага миграции. */
  migrated: boolean;
}

/**
 * Читает данные из версионного конверта.
 *
 * Поддерживаются три формы записи (от новой к самой старой):
 *  1. `{ version, data }` — новый конверт;
 *  2. `{ version, ...поля }` — плоский legacy-конверт (так писались настройки API v2);
 *  3. любой другой JSON — полностью legacy-запись, ей приписывается `legacyVersion`.
 *
 * Данные никогда не удаляются: если JSON битый или ключа нет, возвращается `data: null`.
 */
export function readVersioned<T>(options: ReadVersionedOptions): ReadVersionedResult<T> {
  const { key, currentVersion, migrations = {}, driver = 'local', legacyVersion = 0 } = options;

  const raw = getJSON<unknown>(key, driver);
  if (raw === null || raw === undefined) {
    return { data: null, version: currentVersion, migrated: false };
  }

  let data: unknown;
  let version: number;

  const envelope = asRecord(raw);
  if (envelope && typeof envelope.version === 'number') {
    const { version: envelopeVersion, data: envelopeData, ...rest } = envelope;
    data = 'data' in envelope ? envelopeData : rest;
    version = envelopeVersion;
  } else {
    data = raw;
    version = legacyVersion;
  }

  const migrated = version < currentVersion;
  if (migrated) {
    for (let v = version; v < currentVersion; v += 1) {
      const step = migrations[v];
      if (step) data = step(data);
    }
    version = currentVersion;
  }

  return { data: data as T, version, migrated };
}

/** Записывает данные в версионном конверте `{ version, data }`. */
export function writeVersioned<T>(
  key: string,
  version: number,
  data: T,
  driver: StorageTarget = 'local'
): boolean {
  return setJSON(key, { version, data }, driver);
}
