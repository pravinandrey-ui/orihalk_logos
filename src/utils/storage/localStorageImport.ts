import { BRAND } from '../brand';
import { STORAGE_KEYS } from '../storageKeys';
import type { StorageDriver, StorageEntry } from './types';

/**
 * Первый запуск на новом бэкенде: перенос записей из localStorage в IndexedDB.
 *
 * Это **не** миграция формата и не поддержка прошлых версий: ключи переносятся
 * «ключ → ключ», значения не разбираются. Причина, по которой шаг вообще нужен:
 * бэкендом приложения раньше был localStorage, и у части установок данные лежат
 * там до сих пор. Переезд одноразовый и идемпотентный.
 *
 * Правил ровно три:
 *  - **только свои ключи** — префикс бренда и `book_<id>`; чужие записи на том же
 *    origin (preview-соседи, другие сборки) не трогаем;
 *  - **localStorage не чистим** — это страховка и путь отката;
 *  - **существующее не перетираем** — данные в новом хранилище свежее.
 *
 * Ключи старого бренда (`ai_author_…`) не переносятся: ренейминг удалён вместе с
 * архивными миграциями, а путь переноса такой книги — «Импорт книги из файла».
 */

/** Флаг переноса в служебной записи самого хранилища. */
const META_KEY = STORAGE_KEYS.storageMeta;

/** Свои ключи в localStorage: префикс бренда и документы книг. */
const OWN_PREFIXES: readonly string[] = [BRAND.keyPrefix, STORAGE_KEYS.bookPrefix];

interface LocalImportOutcome {
  /** `true`, если в этот запуск что-то перенесено. */
  migrated: boolean;
  /** Сколько записей реально перенесено. */
  keys: number;
}

interface LocalImportFlag {
  /** Когда перенос отработал впервые. */
  migratedAt: number;
  /** Сколько записей перенесено за всё время. */
  keys: number;
}

function localStore(): Storage | null {
  try {
    return localStorage ?? null;
  } catch {
    return null;
  }
}

/** Записи приложения, оставшиеся в localStorage. */
export function readLocalEntries(): StorageEntry[] {
  const store = localStore();
  if (!store) return [];
  const entries: StorageEntry[] = [];
  try {
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key === null || key === META_KEY) continue;
      if (!OWN_PREFIXES.some(prefix => key.startsWith(prefix))) continue;
      const value = store.getItem(key);
      if (value !== null) entries.push({ key, value });
    }
  } catch {
    return entries;
  }
  return entries;
}

/** Флаг переноса: `null`, если на этом бэкенде его ещё не было. */
async function readFlag(driver: StorageDriver): Promise<LocalImportFlag | null> {
  try {
    const raw = await driver.get(META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    const meta = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    return typeof meta.migratedAt === 'number'
      ? { migratedAt: meta.migratedAt, keys: typeof meta.keys === 'number' ? meta.keys : 0 }
      : null;
  } catch {
    return null;
  }
}

/**
 * Переносит записи приложения из localStorage в драйвер. Повторный запуск
 * ничего не делает: флаг живёт в самом хранилище.
 */
export async function importLocalStorage(driver: StorageDriver): Promise<LocalImportOutcome> {
  if (driver.id === 'localstorage') return { migrated: false, keys: 0 };

  const previous = await readFlag(driver);
  if (previous) return { migrated: false, keys: previous.keys };

  const entries = readLocalEntries();
  if (entries.length === 0) return { migrated: false, keys: 0 };

  let existing: Set<string>;
  try {
    existing = new Set(await driver.getAllKeys());
  } catch {
    existing = new Set();
  }
  const fresh = entries.filter(entry => !existing.has(entry.key));
  if (fresh.length > 0) await driver.setMany(fresh);

  const flag: LocalImportFlag = { migratedAt: Date.now(), keys: fresh.length };
  try {
    await driver.setMany([{ key: META_KEY, value: JSON.stringify(flag) }]);
  } catch {
    /* флаг не критичен: следующий запуск просто перепроверит ключи */
  }

  return { migrated: fresh.length > 0, keys: fresh.length };
}
