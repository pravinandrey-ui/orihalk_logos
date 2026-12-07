import { expect, test, type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../../src/utils/storageKeys';
import { IDB_NAME, RECORD_STORE_NAMES } from '../../src/utils/storage/indexedDbDriver';

/**
 * Хранилище в e2e: изоляция от preview, уборка за тестом и прямая работа с
 * IndexedDB (минуя приложение).
 *
 * Прогон идёт на том же origin, что и preview (сервер поднимает `webServer` из
 * `playwright.config.ts` либо переиспользуется уже запущенный), поэтому «просто
 * почистить хранилище» нельзя: `clear()` стирает книги пользователя и оставляет
 * приложение в пустом состоянии. Здесь копится точный список затронутых ключей,
 * а `test.afterEach` удаляет только их.
 */

/**
 * Имя стора драйвера IndexedDB. Имя БД берётся из драйвера (`IDB_NAME`), чтобы
 * после ребрендинга фикстура и приложение не разъехались.
 */
const IDB_STORE = 'kv';

/**
 * Что тест записал сам — то он и убирает.
 */
interface CleanupTarget {
  /** id книг: убираются документ `book_<id>` и запись в индексе. */
  bookIds?: string[];
  /** Произвольные ключи IndexedDB. */
  dbKeys?: string[];
  /** Ключи localStorage, которые тест создал/перезаписал. */
  localKeys?: string[];
  /** Ключи sessionStorage (журнал ошибок и прочие сессионные отметки). */
  sessionKeys?: string[];
}

const pending: {
  bookIds: Set<string>;
  dbKeys: Set<string>;
  localKeys: Set<string>;
  sessionKeys: Set<string>;
} = {
  bookIds: new Set(),
  dbKeys: new Set(),
  localKeys: new Set(),
  sessionKeys: new Set(),
};

/** Регистрирует ключи теста для уборки после него. */
export function registerStorageCleanup(target: CleanupTarget): void {
  for (const id of target.bookIds ?? []) pending.bookIds.add(id);
  for (const key of target.dbKeys ?? []) pending.dbKeys.add(key);
  for (const key of target.localKeys ?? []) pending.localKeys.add(key);
  for (const key of target.sessionKeys ?? []) pending.sessionKeys.add(key);
}

/**
 * Удаляет **только** записи теста: документы книг, их записи в индексе и
 * созданные ключи IndexedDB/localStorage. Книги пользователя не затрагиваются.
 */
async function cleanupTouchedStorage(page: Page): Promise<void> {
  const bookIds = [...pending.bookIds];
  const dbKeys = [...pending.dbKeys];
  const localKeys = [...pending.localKeys];
  const sessionKeys = [...pending.sessionKeys];
  pending.bookIds.clear();
  pending.dbKeys.clear();
  pending.localKeys.clear();
  pending.sessionKeys.clear();

  const isEmpty =
    bookIds.length === 0 &&
    dbKeys.length === 0 &&
    localKeys.length === 0 &&
    sessionKeys.length === 0;
  if (isEmpty) return;
  if (page.isClosed()) return;

  try {
    // Уводим страницу с SPA до удаления: приложение пишет отложенно, и его
    // собственная запись могла бы вернуть только что удалённые ключи (именно
    // так в индексе оставалась запись книги без документа). Служебная страница
    // того же origin размонтирует приложение и сохраняет доступ к IndexedDB.
    //
    // Только когда есть что убирать в IndexedDB: уборка чистых ключей
    // localStorage/sessionStorage не требует размонтирования SPA, а лишняя
    // навигация — это полная перезагрузка страницы на каждый такой тест.
    if (bookIds.length > 0 || dbKeys.length > 0) {
      await page.goto('/e2e-blank.html', { waitUntil: 'domcontentloaded' });
    }
  } catch {
    /* страница уже ушла — ниже работаем с тем, что есть */
  }

  try {
    await page.evaluate(
      async ([
        dbName,
        storeName,
        bookIdsArg,
        dbKeysArg,
        localKeysArg,
        sessionKeysArg,
        indexKey,
        metaKey,
        prefix,
        recordStores,
      ]) => {
        const removeFromWebStorage = () => {
          for (const key of localKeysArg as string[]) window.localStorage.removeItem(key);
          for (const id of bookIdsArg as string[]) window.localStorage.removeItem(`${prefix}${id}`);
          for (const key of sessionKeysArg as string[]) window.sessionStorage.removeItem(key);
        };
        removeFromWebStorage();

        // Store создаём на upgrade: если БД ещё нет, `open()` без версии создаст
        // её с v1 и без стора — приложение потом не сможет открыть `kv`.
        const opened = await new Promise<IDBDatabase | null>(resolve => {
          const request = indexedDB.open(dbName as string);
          request.onupgradeneeded = () => {
            const created = request.result;
            if (!created.objectStoreNames.contains(storeName as string)) {
              created.createObjectStore(storeName as string);
            }
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => resolve(null);
        });
        if (!opened) return;
        const db = opened;
        if (!db.objectStoreNames.contains(storeName as string)) {
          db.close();
          return;
        }

        await new Promise<void>(resolve => {
          const tx = db.transaction(storeName as string, 'readwrite');
          const store = tx.objectStore(storeName as string);
          // 1. Документы книг теста.
          for (const id of bookIdsArg as string[]) store.delete(`${prefix}${id}`);
          // 2. Запись теста из индекса книг: остальные записи сохраняем как есть.
          const indexRequest = store.get(indexKey as string);
          indexRequest.onsuccess = () => {
            const raw = indexRequest.result as string | undefined;
            if (typeof raw !== 'string') return;
            try {
              const list: Array<{ id?: string }> = JSON.parse(raw);
              if (!Array.isArray(list)) return;
              const filtered = list.filter(entry => !bookIdsArg.includes(entry?.id ?? ''));
              if (filtered.length === list.length) return;
              if (filtered.length === 0) store.delete(indexKey as string);
              else store.put(JSON.stringify(filtered), indexKey as string);
            } catch {
              /* битый индекс — не наше дело, оставляем */
            }
          };
          // 3. Прочие ключи теста (идентификаторы книг, записи прошлых прогонов).
          for (const key of dbKeysArg as string[]) store.delete(key);

          // 4. Снимаем флаг одноразового переноса localStorage → IndexedDB.
          //    Без этого следующий тест, который сеет книгу в localStorage,
          //    получил бы пустое хранилище: перенос уже «случился», а данные
          //    предыдущего теста мы честно удалили. Убираем только `migratedAt`,
          //    остальные поля `__storage_meta__` (`keys`) остаются; повторный
          //    перенос не перетирает уже существующие ключи.
          const metaRequest = store.get(metaKey as string);
          metaRequest.onsuccess = () => {
            const raw = metaRequest.result as string | undefined;
            if (typeof raw !== 'string') return;
            try {
              const meta = JSON.parse(raw) as Record<string, unknown>;
              if (!('migratedAt' in meta)) return;
              delete meta.migratedAt;
              store.put(JSON.stringify(meta), metaKey as string);
            } catch {
              /* метаданные хранилища не нашего формата — не трогаем */
            }
          };

          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        });

        // 5. Записи нормализованной книги: шапка, главы, Библия и срезы версий.
        //    Ключи составные (`[bookId, …]`) — удаляем диапазоном по id книги.
        for (const recordStore of recordStores as string[]) {
          if (!db.objectStoreNames.contains(recordStore)) continue;
          await new Promise<void>(resolve => {
            const tx = db.transaction(recordStore, 'readwrite');
            const recordStoreApi = tx.objectStore(recordStore);
            for (const id of bookIdsArg as string[]) {
              recordStoreApi.delete(IDBKeyRange.bound([id], [id, '\uffff']));
            }
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
            tx.onabort = () => resolve();
          });
        }
        db.close();
      },
      [
        IDB_NAME,
        IDB_STORE,
        bookIds,
        dbKeys,
        localKeys,
        sessionKeys,
        STORAGE_KEYS.booksIndex,
        STORAGE_KEYS.storageMeta,
        STORAGE_KEYS.bookPrefix,
        RECORD_STORE_NAMES as string[],
      ] as [
        string,
        string,
        string[],
        string[],
        string[],
        string[],
        string,
        string,
        string,
        string[],
      ]
    );
  } catch {
    /* страница закрыта или упала — уборка не должна ронять прогон */
  }
}

test.beforeEach(() => {
  pending.bookIds.clear();
  pending.dbKeys.clear();
  pending.localKeys.clear();
});

test.afterEach(async ({ page }) => {
  await cleanupTouchedStorage(page);
});

/** Прямая запись в IndexedDB — минуя приложение (проверяем путь чтения с нуля). */
export async function writeIndexedDbEntries(
  page: Page,
  entries: Array<[string, string]>
): Promise<void> {
  registerStorageCleanup({ dbKeys: entries.map(([key]) => key) });
  await page.evaluate(
    async ([dbName, storeName, recordStores, pairs]) => {
      const open = () =>
        new Promise<IDBDatabase>((resolve, reject) => {
          // Без версии: БД приложения уже v2 (KV + записи книги), и `open(…, 1)`
          // упал бы с VersionError.
          const request = indexedDB.open(dbName as string);
          request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(storeName as string)) {
              db.createObjectStore(storeName as string);
            }
            for (const recordStore of recordStores as string[]) {
              if (!db.objectStoreNames.contains(recordStore)) db.createObjectStore(recordStore);
            }
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });

      const db = await open();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName as string, 'readwrite');
        const store = tx.objectStore(storeName as string);
        for (const [key, value] of pairs as Array<[string, string]>) store.put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      db.close();
    },
    [IDB_NAME, IDB_STORE, RECORD_STORE_NAMES as string[], entries] as [
      string,
      string,
      string[],
      Array<[string, string]>,
    ]
  );
}

/** Содержимое ключа в IndexedDB: `null`, если записи нет. */
export async function readIndexedDbValue(page: Page, key: string): Promise<string | null> {
  return page.evaluate(
    async ([dbName, storeName, entryKey]) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(dbName as string);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const value = await new Promise<string | undefined>((resolve, reject) => {
        const tx = db.transaction(storeName as string, 'readonly');
        const request = tx.objectStore(storeName as string).get(entryKey as string);
        request.onsuccess = () => resolve(request.result as string | undefined);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return value ?? null;
    },
    [IDB_NAME, IDB_STORE, key] as [string, string, string]
  );
}

/**
 * Ждёт, пока значение ключа действительно уйдёт в драйвер.
 *
 * Запись в приложении отложенная (`DEFAULT_WRITE_DEBOUNCE_MS` в
 * `utils/storage/memoryCache.ts`), а перезагрузка страницы обрывает ещё не
 * сброшенную пачку. Поэтому тест, который перезагружается сразу после действия,
 * обязан дождаться фактической записи — иначе он гоняется с дебаунсом и падает
 * «через раз» (так вёл себя `counters.spec.ts`).
 */
export async function waitForIndexedDbValue(
  page: Page,
  key: string,
  expected: string
): Promise<void> {
  await expect
    .poll(() => readIndexedDbValue(page, key), { timeout: 10_000 })
    .toContain(expected);
}

/** Список ключей IndexedDB — так проверяем, что перенос из localStorage состоялся. */
export async function readIndexedDbKeys(page: Page): Promise<string[]> {
  return page.evaluate(
    async ([dbName, storeName]) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(dbName as string);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
        const tx = db.transaction(storeName as string, 'readonly');
        const request = tx.objectStore(storeName as string).getAllKeys();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return keys.map(key => String(key));
    },
    [IDB_NAME, IDB_STORE] as [string, string]
  );
}

/**
 * Запись нормализованной книги из object store (`books`/`chapters`/`entities`/
 * `snapshots`). Ключ — строка из `recordKeys` (`bookId`, `bookId␟chapterId`):
 * в IndexedDB он хранится массивом, поэтому разделитель разворачивается здесь.
 */
export async function readRecordValue(
  page: Page,
  store: string,
  key: string
): Promise<string | null> {
  return page.evaluate(
    async ([dbName, storeName, entryKey]) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(dbName as string);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      if (!db.objectStoreNames.contains(storeName as string)) {
        db.close();
        return null;
      }
      const idbKey = (entryKey as string).split('\u001f');
      const value = await new Promise<string | undefined>((resolve, reject) => {
        const tx = db.transaction(storeName as string, 'readonly');
        const request = tx.objectStore(storeName as string).get(idbKey);
        request.onsuccess = () => resolve(request.result as string | undefined);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return value ?? null;
    },
    [IDB_NAME, store, key] as [string, string, string]
  );
}
