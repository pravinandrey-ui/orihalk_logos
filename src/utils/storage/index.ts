import {
  attachDriver,
  detachDriver,
  flushMemoryCache,
  getAttachedDriver,
  hydrateCache,
  hydrateRecords,
} from './memoryCache';
import { createEmulatedRecordStore, isEmulatedRecordEntry } from './recordEmulation';
import { resetBookRecordCache } from './bookPersistence';
import { resetSnapshotStore } from './snapshotStore';
import { invalidateAssembledBook } from './bookAssembler';
import { createIndexedDbDriver, isIndexedDbAvailable } from './indexedDbDriver';
import { createLocalStorageDriver, isLocalStorageAvailable } from './localStorageDriver';
import { importLocalStorage } from './localStorageImport';
import { reportError } from '../errorReporter';
import { flushEmergencyDraft, flushPendingContent } from '../pendingEdits';
import type { DriverId, StorageDriver, StorageEntry, StorageEstimate } from './types';

export * from './types';
export {
  DEFAULT_WRITE_DEBOUNCE_MS,
  DOCUMENT_WRITE_DEBOUNCE_MS,
  beginBookWrite,
  cacheEntries,
  cacheGet,
  cacheHas,
  cacheKeys,
  cacheSet,
  cacheRemove,
  cacheSizeBytes,
  clearPersistError,
  confirmBookWrite,
  flushMemoryCache,
  getAttachedDriver,
  getCacheWriteState,
  getLastFlushAt,
  getPersistError,
  isCacheActive,
  reportCacheWriteError,
  subscribeMemoryCache,
} from './memoryCache';
export { importLocalStorage } from './localStorageImport';
/**
 * Зеркало рукописи на диск: детекторы, handle папки, атомарная запись, очередь
 * и кольцевые копии. Реэкспорт — чтобы UI не собирал пять модулей по отдельности.
 */
export * from './mirrorIndex';
export { IDB_NAME, createIndexedDbDriver, isIndexedDbAvailable } from './indexedDbDriver';
export { createLocalStorageDriver, isLocalStorageAvailable } from './localStorageDriver';

interface InitStorageResult {
  /** Выбранный бэкенд. */
  driverId: DriverId;
  /** Аварийный режим: память без персиста или не удалось прочитать существующие данные. */
  degraded?: 'memory-fallback' | 'storage-unreadable';
  error?: string;
}

interface InitStorageOptions {
  /** Явный драйвер (тесты, exe-сборка): иначе — автовыбор с фолбэком. */
  driver?: StorageDriver;
  /** Пропустить установку обработчиков `pagehide`/`visibilitychange`. */
  skipLifecycleHooks?: boolean;
}

/** Последний рубеж: хранилища недоступны — работаем в памяти (как и раньше, без персиста). */
export function createMemoryDriver(): StorageDriver {
  const data = new Map<string, string>();
  return {
    id: 'memory',
    capabilities: { persistent: false, quotaAware: false, transactional: true },
    async getAllKeys() {
      return Array.from(data.keys());
    },
    async getAll() {
      return Array.from(data, ([key, value]) => ({ key, value }));
    },
    async get(key) {
      return data.get(key) ?? null;
    },
    async setMany(entries) {
      for (const entry of entries) data.set(entry.key, entry.value);
    },
    async remove(key) {
      data.delete(key);
    },
    async clear() {
      data.clear();
    },
  };
}

/**
 * Реестр драйверов — точка расширения для exe-сборки (Electron IPC / Tauri fs):
 * драйвер добавляется `registerStorageDriver` и попадает в порядок проб
 * `probeOrder` одним значением `DriverId`. Как это делается — `docs/STORAGE.md`.
 */
const driverRegistry = new Map<DriverId, () => StorageDriver>();

registerStorageDriver('indexeddb', createIndexedDbDriver);
registerStorageDriver('localstorage', createLocalStorageDriver);
registerStorageDriver('memory', createMemoryDriver);

export function registerStorageDriver(id: DriverId, factory: () => StorageDriver): void {
  driverRegistry.set(id, factory);
}

let initPromise: Promise<InitStorageResult> | null = null;
let initResult: InitStorageResult | null = null;
let lifecycleInstalled = false;

/** Выбранный бэкенд (`null` до `initStorage`). */
export function getStorageBackend(): DriverId | null {
  return getAttachedDriver()?.id ?? null;
}

/** Результат инициализации: `null` до первого `initStorage`. */
export function getStorageInitResult(): InitStorageResult | null {
  return initResult;
}

/** Оценка квоты выбранного бэкенда (`null`, если драйвер её не умеет). */
export async function storageEstimate(): Promise<StorageEstimate | null> {
  const driver = getAttachedDriver();
  if (!driver?.estimate) return null;
  try {
    return await driver.estimate();
  } catch {
    return null;
  }
}

/** Принудительный сброс очереди записи (перед закрытием страницы, сменой книги). */
export function flushStorage(): Promise<void> {
  return flushMemoryCache();
}

function installLifecycleHooks(): void {
  if (lifecycleInstalled || typeof window === 'undefined' || !window.addEventListener) return;
  lifecycleInstalled = true;
  const flush = () => {
    // Сначала — отложенный ввод редактора в стор (debounce 600 мс), потом очередь
    // хранилища: иначе последние набранные символы не доходят до записи.
    flushPendingContent();
    // Строго после основного флашера: черновик фиксирует уже актуальный текст
    // синхронно, а отложенная запись в драйвер может не успеть до выгрузки.
    flushEmergencyDraft();
    void flushStorage();
  };
  // `pagehide` ловит закрытие вкладки/навигацию, `visibilitychange` — уход в фон
  // (мобильные браузеры часто «замораживают» страницу без pagehide).
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}

/** Best-effort запрос постоянного хранилища: браузер решает сам, отказ не критичен. */
async function requestPersistence(): Promise<void> {
  try {
    await navigator?.storage?.persist?.();
  } catch {
    /* приватный режим / нет API — продолжаем без персиста */
  }
}

function probeOrder(override?: StorageDriver): DriverId[] {
  if (override) return [override.id];
  // Порядок проб — данные реестра, а не набор `if`: новый драйвер вставляется
  // в этот список и начинает участвовать в выборе бэкенда.
  return ['indexeddb', 'localstorage', 'memory'];
}

function createDriver(id: DriverId, override?: StorageDriver): StorageDriver | null {
  if (override && override.id === id) return override;
  const factory = driverRegistry.get(id);
  if (!factory) return null;
  try {
    return factory();
  } catch {
    return null;
  }
}

/** Драйвер доступен, если он отвечает на пробное чтение. */
async function driverWorks(driver: StorageDriver): Promise<boolean> {
  if (driver.id === 'indexeddb' && !isIndexedDbAvailable()) return false;
  if (driver.id === 'localstorage' && !isLocalStorageAvailable()) return false;
  try {
    await driver.getAllKeys();
    return true;
  } catch {
    return false;
  }
}

/**
 * Загрузка хранилища: драйвер → записи → гидратация кэша → гидратация записей.
 *
 * Никаких проверок прошлых версий здесь нет: схема книги — v5 (`data/bookSchema.ts`),
 * а архивные миграции (бренд, монолитный документ, настройки v1) удалены. Есть
 * только первый запуск на новом бэкенде: записи приложения, оставшиеся в
 * localStorage, переезжают в драйвер (`importLocalStorage`).
 */
async function boot(options: InitStorageOptions): Promise<InitStorageResult> {
  let driver: StorageDriver | null = null;
  let entries: StorageEntry[] | null = null;
  let degraded: InitStorageResult['degraded'];
  let bootError: string | undefined;
  let readFailure: unknown = null;

  for (const id of probeOrder(options.driver)) {
    const candidate = createDriver(id, options.driver);
    if (!candidate) continue;
    if (!(await driverWorks(candidate))) continue;
    try {
      entries = await candidate.getAll();
      driver = candidate;
      break;
    } catch (error) {
      readFailure = error;
      reportError(error, 'storage:read-all', { silent: true });
    }
  }

  if (!driver) {
    driver = createMemoryDriver();
    entries = [];
    degraded = readFailure ? 'storage-unreadable' : 'memory-fallback';
    bootError = readFailure
      ? 'Не удалось прочитать данные хранилища. Запись остановлена, чтобы не перезаписать книги.'
      : 'Хранилище браузера недоступно: изменения сохранятся только до закрытия вкладки.';
  }

  // Драйверы без нативных object stores получают эмуляцию записей через KV.
  const records = driver.records ?? createEmulatedRecordStore(driver);
  attachDriver(driver, records);

  let loadedEntries = entries ?? [];
  if (!readFailure) {
    // 1. Первый запуск на этом бэкенде: переносим свои записи из localStorage.
    //    Идёт до гидратации — иначе кэш наполнился бы пустым хранилищем.
    try {
      const imported = await importLocalStorage(driver);
      if (imported.migrated) loadedEntries = await driver.getAll();
    } catch (error) {
      reportError(error, 'storage:importLocalStorage', { silent: true });
      degraded = 'storage-unreadable';
      bootError =
        'Не удалось перенести данные хранилища. Запись остановлена, чтобы не перезаписать книги.';
    }
  }

  // 2. Гидратация синхронного кэша: с этого момента приложение читает мгновенно.
  // У KV-эмуляции записи книги лежат под служебным префиксом — в KV-кэш они не едут.
  hydrateCache(driver.records ? loadedEntries : loadedEntries.filter(entry => !isEmulatedRecordEntry(entry)));

  // 3. Гидратация записей: шапки, главы, Библия. Снимки версий НЕ читаются —
  //    их поднимает диалог истории (`snapshotStore`).
  try {
    hydrateRecords({
      books: await records.list('books'),
      chapters: await records.list('chapters'),
      entities: await records.list('entities'),
    });
  } catch (error) {
    reportError(error, 'storage:hydrateRecords', { silent: true });
    degraded = 'storage-unreadable';
    bootError =
      'Не удалось прочитать записи книг. Запись остановлена, чтобы не перезаписать данные.';
  }

  if (driver.id === 'indexeddb') void requestPersistence();

  if (!options.skipLifecycleHooks) installLifecycleHooks();

  initResult = {
    driverId: driver.id,
    ...(degraded ? { degraded } : {}),
    ...(bootError ? { error: bootError } : {}),
  };
  return initResult;
}

/**
 * Инициализация хранилища: выбор драйвера (IDB → localStorage → память),
 * переезд записей из localStorage и гидратация кэша.
 * **Обязательный** первый шаг boot — сторы импортируются только после него,
 * поэтому их модульный инициализатор читает уже гидрированный кэш.
 */
export function initStorage(options: InitStorageOptions = {}): Promise<InitStorageResult> {
  if (!initPromise) initPromise = boot(options);
  return initPromise;
}

/** Сброс между тестами/сессиями: отцепляет драйвер и разрешает повторный `initStorage`. */
export function resetStorage(): void {
  detachDriver();
  resetSnapshotStore();
  resetBookRecordCache();
  invalidateAssembledBook();
  initPromise = null;
  initResult = null;
}
