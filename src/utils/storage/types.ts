/**
 * Контракт слоя хранения.
 *
 * Приложение читает хранилище **синхронно** (сторы читают состояние при импорте
 * модуля, UI — в рендере), поэтому драйвер общается только через асинхронный
 * фасад (`StorageDriver`), а рантайм-источником правды служит синхронный
 * in-memory кэш (`memoryCache`). Драйверы:
 *
 *  - `indexeddb`   — веб-бэкенд (по умолчанию);
 *  - `localstorage`— фолбэк (приватный режим, отключённая IDB, старые браузеры);
 *  - `memory`      — последний рубеж: если недоступно ничего, работаем в памяти.
 *
 * Файловый драйвер под exe-сборку — точка расширения, а не заглушка в коде:
 * драйвер добавляется `registerStorageDriver` и одним значением в порядок проб
 * (`docs/STORAGE.md`).
 *
 * Ключи не переименовываются: драйвер — это KV «ключ → строка», значения
 * упаковывает вызывающий код (`localStore`).
 */
export type DriverId = 'indexeddb' | 'localstorage' | 'memory';

/** Одна запись KV: значение — всегда строка (JSON сериализует вызывающий код). */
export interface StorageEntry {
  key: string;
  value: string;
}

interface StorageCapabilities {
  /** Хранилище переживает перезапуск процесса/браузера. */
  persistent: boolean;
  /** Драйвер умеет отдавать оценку квоты (`navigator.storage.estimate` и аналоги). */
  quotaAware: boolean;
  /** Драйвер принимает батч записей одной транзакцией. */
  transactional: boolean;
}

export interface StorageEstimate {
  /** Занято байт. */
  usage: number;
  /** Доступно байт. `0` — квота неизвестна. */
  quota: number;
}

/**
 * Нормализованные записи книги: шапка, главы, Библия, снимки версий и вложения
 * (обложка, иллюстрации) живут отдельно. KV-часть драйвера не меняется — записи
 * только дополняют её.
 *
 * `assets` — ленивый store, как `snapshots`: в стартовый пейлоад байты картинок
 * не едут, они читаются по требованию (`storage/assetStore.ts`).
 */
export type RecordStoreId = 'books' | 'chapters' | 'entities' | 'snapshots' | 'assets';

export interface RecordStoreApi {
  /** Все записи одного store. */
  list(store: RecordStoreId): Promise<StorageEntry[]>;
  /**
   * Записи одной области (книги/главы) без чтения чужих записей store.
   * Необязательный: фолбэк — отфильтровать `list(store)`. IndexedDB читает
   * диапазон ключей, KV-эмуляция — только подходящие ключи.
   */
  listScope?(store: RecordStoreId, scopeKey: string): Promise<StorageEntry[]>;
  get(store: RecordStoreId, key: string): Promise<string | null>;
  getMany(store: RecordStoreId, keys: string[]): Promise<StorageEntry[]>;
  putMany(store: RecordStoreId, entries: StorageEntry[]): Promise<void>;
  removeMany(store: RecordStoreId, keys: string[]): Promise<void>;
  /** Удалить все записи области (книги): диапазон по `[bookId]`. */
  removeScope(store: RecordStoreId, scopeKey: string): Promise<void>;
}

export interface StorageDriver {
  readonly id: DriverId;
  readonly capabilities: StorageCapabilities;
  /**
   * Нормализованные записи. Необязательны: драйверы без нативной поддержки
   * получают эмуляцию через те же KV-методы (префикс в `recordEmulation`).
   */
  readonly records?: RecordStoreApi;
  /** Все ключи хранилища. */
  getAllKeys(): Promise<string[]>;
  /** Все записи целиком (гидратация кэша). */
  getAll(): Promise<StorageEntry[]>;
  get(key: string): Promise<string | null>;
  /** Запись пачки: одна транзакция (IndexedDB) — ради скорости на больших библиотеках. */
  setMany(entries: StorageEntry[]): Promise<void>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
  /** Оценка квоты, если драйвер её поддерживает. */
  estimate?(): Promise<StorageEstimate | null>;
}
