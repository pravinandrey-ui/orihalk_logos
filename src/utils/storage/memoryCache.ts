import { decodeRecordKey, keyInScope } from './recordKeys';
import type {
  RecordStoreApi,
  RecordStoreId,
  StorageDriver,
  StorageEntry,
} from './types';

/**
 * Синхронный in-memory KV-кэш перед асинхронным драйвером.
 *
 * Все чтения приложения идут сюда (мгновенно, синхронно), а запись сначала
 * попадает в память и лишь **отложенно** (trailing debounce) уходит в драйвер —
 * поэтому UI не блокируется на IndexedDB и не перерисовывается на каждый символ.
 *
 * Пока драйвер не подключён (`attach` не вызван), кэш считается неактивным и
 * `localStore` работает напрямую с localStorage — так приложение и юнит-тесты
 * ведут себя как раньше до `initStorage()`.
 */

/** Дебаунс для мелких значений: настройки, uiPrefs, индексы. */
export const DEFAULT_WRITE_DEBOUNCE_MS = 150;
/** Дебаунс для документов книг: текст главы пишется пачками. */
export const DOCUMENT_WRITE_DEBOUNCE_MS = 500;
/** Потолок отложенной записи: длинная серия правок всё равно уходит на диск. */
const MAX_WRITE_DEBOUNCE_MS = 4000;

export interface CacheWriteState {
  /** Сколько записей ещё не улетело в драйвер: KV + книги + удаления областей. */
  pending: number;
  /** Сброс уже снял очередь, но драйвер ещё не подтвердил запись. */
  flushing: boolean;
  /** Ошибка последнего сброса или записи конкретной книги (для плашки/индикатора). */
  error: unknown;
}

type Listener = () => void;

interface PendingRecord {
  store: RecordStoreId;
  key: string;
  value: string | null;
  /** Владелец записи — по нему ошибка сброса не смешивается с чужими книгами. */
  bookId: string;
  /** Ревизия записи книги на момент постановки в очередь. */
  revision: number;
}

interface PendingScope {
  store: RecordStoreId;
  scopeKey: string;
  bookId: string;
  revision: number;
}

interface BookWriteError {
  error: unknown;
  revision: number;
}

/** Ключ для ошибок вне конкретной книги (совместимость со старым API). */
const GENERAL_WRITE_ERROR_KEY = '';

const values = new Map<string, string>();
/** Ожидающие записи: `null` — удаление ключа. */
const pending = new Map<string, string | null>();
const listeners = new Set<Listener>();

/**
 * Нормализованные записи в памяти. Снимки версий сюда не гидрируются: они
 * читаются лениво (`snapshotStore`), но и их кэш живёт здесь же после чтения.
 */
const recordValues = new Map<RecordStoreId, Map<string, string>>();
/** Ожидающие записи: значение `null` — удаление ключа. */
const recordPending = new Map<string, PendingRecord>();
/** Удаления областей (книг) — диапазон, а не перебор ключей в вызове. */
const recordScopeRemovals = new Map<string, PendingScope>();
/**
 * KV-ключи, которые нельзя удалять раньше, чем нормализованные записи книги
 * доедут до диска. Старый монолит — резервная копия: удалив его первым, мы при
 * сбое записи или закрытии вкладки остаёмся без обеих копий.
 */
const deferredRemovals = new Set<string>();
/** Печать состояния записей: по ней мемоизирует сборщик книги. */
let recordStamp = 0;

function recordMap(store: RecordStoreId): Map<string, string> {
  let map = recordValues.get(store);
  if (!map) {
    map = new Map();
    recordValues.set(store, map);
  }
  return map;
}

let driver: StorageDriver | null = null;
let recordsApi: RecordStoreApi | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let timerDeadline = 0;
let firstDirtyAt: number | null = null;
let lastError: unknown = null;
let lastFlushAt: number | null = null;
/** Ревизии записей по книге: растут на каждом `saveBookToStorage`. */
const bookWriteRevisions = new Map<string, number>();
/** Незакрытые ошибки записи по книге: чужие книги и пустой flush их не снимают. */
const bookWriteErrors = new Map<string, BookWriteError>();
/** Сколько раз подряд сброс упал — ограничивает авто-повторы, чтобы не крутить цикл. */
let flushFailureCount = 0;
/** Идёт запись в драйвер (подтверждения ещё нет): «Сохранено» пока рано. */
let flushing = false;

function bookIdOfRecordKey(key: string): string {
  return decodeRecordKey(key)[0] || key;
}

function currentBookRevision(bookId: string): number {
  return bookWriteRevisions.get(bookId) ?? 0;
}

/**
 * Начать новую ревизию записи книги. Возвращает номер, с которым будут
 * связаны поставленные в очередь записи и возможная ошибка этого сохранения.
 */
export function beginBookWrite(bookId: string): number {
  const next = currentBookRevision(bookId) + 1;
  bookWriteRevisions.set(bookId, next);
  return next;
}

function setBookWriteError(bookId: string, error: unknown, revision: number): void {
  if (error === null || error === undefined) return;
  const existing = bookWriteErrors.get(bookId);
  if (existing && existing.revision > revision) return;
  if (existing && existing.error === error && existing.revision === revision) return;
  bookWriteErrors.set(bookId, { error, revision });
  notify();
}

/**
 * Подтвердить запись книги: снять ошибку, только если она относится к этой же
 * или более старой ревизии. Ошибка более новой версии остаётся.
 */
export function confirmBookWrite(bookId: string, upToRevision?: number): void {
  const existing = bookWriteErrors.get(bookId);
  if (!existing) return;
  if (upToRevision !== undefined && existing.revision > upToRevision) return;
  bookWriteErrors.delete(bookId);
  notify();
}

function aggregateError(): unknown {
  if (lastError !== null) return lastError;
  for (const entry of bookWriteErrors.values()) return entry.error;
  return null;
}

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      /* слушатель статуса не должен ломать запись */
    }
  }
}

function clearTimer(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  timerDeadline = 0;
}

/**
 * Планирует сброс очереди. Дедлайн — минимальный из запрошенных (мелкая запись
 * не ждёт большой), с жёстким потолком `MAX_WRITE_DEBOUNCE_MS` от первой грязной
 * записи, чтобы непрерывный ввод не откладывал сохранение бесконечно.
 */
function scheduleFlush(delay: number): void {
  if (!driver) return;
  const now = Date.now();
  if (firstDirtyAt === null) firstDirtyAt = now;
  const budget = Math.max(0, MAX_WRITE_DEBOUNCE_MS - (now - firstDirtyAt));
  const effective = Math.min(delay, budget);
  const deadline = now + effective;
  if (flushTimer !== null && timerDeadline <= deadline) return;
  clearTimer();
  timerDeadline = deadline;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    timerDeadline = 0;
    void flushMemoryCache();
  }, effective);
}

/** Подписка на состояние очереди записи (индикатор «Сохраняю…» / «Сохранено»). */
export function subscribeMemoryCache(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const writeStates = new Map<string, CacheWriteState>();

/** Всё, что ещё не подтверждено драйвером — включая записи рукописи. */
function queuedWriteCount(): number {
  return pending.size + recordPending.size + recordScopeRemovals.size + deferredRemovals.size;
}

export function getCacheWriteState(bookId?: string): CacheWriteState {
  const count = queuedWriteCount();
  const error =
    bookId === undefined
      ? aggregateError()
      : bookWriteErrors.get(bookId)?.error ?? null;
  const key = bookId ?? '*';
  const previous = writeStates.get(key);
  if (
    previous &&
    previous.pending === count &&
    previous.flushing === flushing &&
    previous.error === error
  ) {
    return previous;
  }
  const next = { pending: count, flushing, error };
  writeStates.set(key, next);
  return next;
}

export function getPersistError(): unknown {
  return aggregateError();
}

export function clearPersistError(): void {
  if (lastError === null && bookWriteErrors.size === 0) return;
  lastError = null;
  bookWriteErrors.clear();
  notify();
}

/**
 * Зафиксировать ошибку **синхронной** записи книги.
 *
 * Обычно сбой записи приходит из отложенной очереди драйвера, но сохранение
 * может упасть раньше — до того, как что-либо попало в очередь (например,
 * повреждённая запись главы останавливает запись книги целиком). Без этого
 * сигнала индикатор показывал бы «Сохранено» после реально неудавшейся записи.
 */
export function reportCacheWriteError(
  error: unknown,
  options: { bookId?: string; revision?: number } = {}
): void {
  if (error === null || error === undefined) return;
  const bookId = options.bookId ?? GENERAL_WRITE_ERROR_KEY;
  const revision = options.revision ?? (bookId ? currentBookRevision(bookId) : 0);
  setBookWriteError(bookId, error, revision);
}

/** Время последнего успешного сброса (для индикатора «Сохранено»). */
export function getLastFlushAt(): number | null {
  return lastFlushAt;
}

/** Кэш активен только после `attach` (см. `initStorage`). */
export function isCacheActive(): boolean {
  return driver !== null;
}

export function getAttachedDriver(): StorageDriver | null {
  return driver;
}

/**
 * Подключает драйвер; до этого запись идёт напрямую в localStorage. Второй
 * аргумент — API записей (нативный или эмуляция) — без него книга пишется только
 * в KV, как до нормализации.
 */
export function attachDriver(next: StorageDriver, records: RecordStoreApi | null = null): void {
  driver = next;
  recordsApi = records ?? next.records ?? null;
}

/** Отключает драйвер и очищает память (сброс между тестами/сессиями). */
export function detachDriver(): void {
  clearTimer();
  driver = null;
  recordsApi = null;
  values.clear();
  pending.clear();
  recordValues.clear();
  recordPending.clear();
  recordScopeRemovals.clear();
  deferredRemovals.clear();
  recordStamp = 0;
  firstDirtyAt = null;
  lastError = null;
  lastFlushAt = null;
  bookWriteRevisions.clear();
  bookWriteErrors.clear();
  writeStates.clear();
  flushFailureCount = 0;
  flushing = false;
}

/** API записей подключённого драйвера (`null` до `initStorage` / без поддержки). */
export function getRecordApi(): RecordStoreApi | null {
  return recordsApi;
}

/** Активна ли нормализованная запись книги (драйвер + API записей). */
export function isRecordCacheActive(): boolean {
  return driver !== null && recordsApi !== null;
}

/** Дописывает записи в кэш, не трогая остальные (ленивая загрузка снимков). */
export function mergeRecords(entriesByStore: Partial<Record<RecordStoreId, StorageEntry[]>>): void {
  let changed = false;
  for (const [store, entries] of Object.entries(entriesByStore)) {
    if (!entries || entries.length === 0) continue;
    const map = recordMap(store as RecordStoreId);
    for (const entry of entries) {
      map.set(entry.key, entry.value);
      changed = true;
    }
  }
  if (!changed) return;
  recordStamp += 1;
  notify();
}

/** Наполняет кэш записями (`books`/`chapters`/`entities`) после гидратации. */
export function hydrateRecords(entriesByStore: Partial<Record<RecordStoreId, StorageEntry[]>>): void {
  recordValues.clear();
  recordPending.clear();
  recordScopeRemovals.clear();
  for (const [store, entries] of Object.entries(entriesByStore)) {
    if (!entries) continue;
    const map = recordMap(store as RecordStoreId);
    for (const entry of entries) map.set(entry.key, entry.value);
  }
  recordStamp += 1;
  notify();
}

/** Печать состояния записей: меняется на каждой записи/удалении/гидратации. */
export function getRecordStamp(): number {
  return recordStamp;
}

/** Запись из кэша; `null` — её нет. */
export function recordGet(store: RecordStoreId, key: string): string | null {
  const value = recordValues.get(store)?.get(key);
  return value === undefined ? null : value;
}

/** Все записи store из кэша. */
export function recordList(store: RecordStoreId): StorageEntry[] {
  const map = recordValues.get(store);
  if (!map) return [];
  return Array.from(map, ([key, value]) => ({ key, value }));
}

/**
 * Записи области (книги) из кэша. Идём прямо по `Map`: `recordList(store)` сначала
 * материализовал бы **все** записи store в массив и только потом отфильтровал бы
 * их — на библиотеке с сотнями глав это лишние аллокации на каждую сборку книги.
 */
export function recordScopeEntries(store: RecordStoreId, scopeKey: string): StorageEntry[] {
  const map = recordValues.get(store);
  if (!map) return [];
  const entries: StorageEntry[] = [];
  for (const [key, value] of map) {
    if (keyInScope(key, scopeKey)) entries.push({ key, value });
  }
  return entries;
}

/**
 * Коммутативная сводка по записям store: сумма хешей пар «ключ → значение» плюс
 * число записей. Порядок обхода `Map` не влияет на результат, поэтому сводку
 * можно сравнивать между сессиями (например, как отпечаток библиотеки).
 */
export function recordDigest(store: RecordStoreId): string {
  const map = recordValues.get(store);
  if (!map) return '0:0';
  let hash = 2166136261;
  let count = 0;
  for (const [key, value] of map) {
    const pair = Math.imul(hashString(key) ^ hashString(value), 16777619) >>> 0;
    hash = (hash + pair) >>> 0;
    count += 1;
  }
  return `${count}:${hash.toString(36)}`;
}

/** Хеш строки (FNV-1a): компактная подпись для маркеров и сравнения записей. */
export function digestText(value: string): string {
  return hashString(value).toString(36);
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
}

/** Есть ли в store хоть одна запись области — без аллокации массива записей. */
export function recordScopeHas(store: RecordStoreId, scopeKey: string): boolean {
  const map = recordValues.get(store);
  if (!map) return false;
  for (const key of map.keys()) {
    if (keyInScope(key, scopeKey)) return true;
  }
  return false;
}

/**
 * Забыть запись только в памяти, без постановки удаления в очередь.
 *
 * Нужно там, где драйвер уже обновлён напрямую (вложения пишутся минуя очередь —
 * картинка большая, и «сохраню через полсекунды» недопустимо): кэш обязан
 * перестать отдавать запись, иначе UI покажет удалённую картинку.
 */
export function recordForget(store: RecordStoreId, key: string): void {
  const map = recordValues.get(store);
  if (!map?.delete(key)) return;
  recordStamp += 1;
  notify();
}

/** Наполняет кэш содержимым драйвера (гидратация на boot). */
export function hydrateCache(entries: StorageEntry[]): void {
  values.clear();
  pending.clear();
  deferredRemovals.clear();
  clearTimer();
  firstDirtyAt = null;
  for (const entry of entries) values.set(entry.key, entry.value);
  notify();
}

export function cacheGet(key: string): string | null {
  const value = values.get(key);
  return value === undefined ? null : value;
}

export function cacheHas(key: string): boolean {
  return values.has(key);
}

export function cacheKeys(): string[] {
  return Array.from(values.keys());
}

export function cacheEntries(): StorageEntry[] {
  return Array.from(values, ([key, value]) => ({ key, value }));
}

/** Оценка занятого объёма в байтах (1 символ JS UTF-16 ≈ 2 байта). */
export function cacheSizeBytes(): number {
  let chars = 0;
  for (const [key, value] of values) chars += key.length + value.length;
  for (const map of recordValues.values()) {
    for (const [key, value] of map) chars += key.length + value.length;
  }
  return chars * 2;
}

/**
 * Записывает значение в память (синхронно) и планирует сброс в драйвер.
 * Возвращает `false`, только если кэш неактивен — тогда решает вызывающий код.
 */
export function cacheSet(
  key: string,
  value: string,
  debounceMs: number = DEFAULT_WRITE_DEBOUNCE_MS
): boolean {
  if (!driver) return false;
  values.set(key, value);
  pending.set(key, value);
  scheduleFlush(debounceMs);
  notify();
  return true;
}

export function cacheRemove(key: string, debounceMs: number = DEFAULT_WRITE_DEBOUNCE_MS): boolean {
  if (!driver) return false;
  values.delete(key);
  pending.set(key, null);
  scheduleFlush(debounceMs);
  notify();
  return true;
}

/**
 * Удалить KV-ключ **после** успешного сброса нормализованных записей.
 *
 * Обычный `cacheRemove` уходит в общий батч, а документы книги дебаунсятся
 * дольше — значит, монолит удалился бы раньше, чем записи попали на диск.
 * При сбое записи (квота) или закрытии вкладки в этот зазор книга пропала бы
 * из обеих копий. Поэтому такое удаление ждёт, пока записи точно записаны.
 */
export function cacheRemoveAfterRecords(key: string): boolean {
  if (!driver) return false;
  const existed = values.has(key) || pending.has(key);
  // Значение больше не должно читаться из кэша и не должно уйти в драйвер.
  values.delete(key);
  pending.delete(key);
  if (!existed) return true;
  deferredRemovals.add(key);
  scheduleFlush(DOCUMENT_WRITE_DEBOUNCE_MS);
  notify();
  return true;
}

function pendingRecordId(store: RecordStoreId, key: string): string {
  return `${store}\u001f${key}`;
}

/** Записывает запись в память и планирует её отправку в целевой store. */
export function recordSet(
  store: RecordStoreId,
  key: string,
  value: string,
  debounceMs: number = DOCUMENT_WRITE_DEBOUNCE_MS
): boolean {
  if (!driver || !recordsApi) return false;
  const bookId = bookIdOfRecordKey(key);
  recordMap(store).set(key, value);
  recordPending.set(pendingRecordId(store, key), {
    store,
    key,
    value,
    bookId,
    revision: currentBookRevision(bookId),
  });
  recordStamp += 1;
  scheduleFlush(debounceMs);
  notify();
  return true;
}

/** Удаляет запись из памяти и планирует удаление в store. */
export function recordRemove(
  store: RecordStoreId,
  key: string,
  debounceMs: number = DOCUMENT_WRITE_DEBOUNCE_MS
): boolean {
  if (!driver || !recordsApi) return false;
  const bookId = bookIdOfRecordKey(key);
  recordValues.get(store)?.delete(key);
  recordPending.set(pendingRecordId(store, key), {
    store,
    key,
    value: null,
    bookId,
    revision: currentBookRevision(bookId),
  });
  recordStamp += 1;
  scheduleFlush(debounceMs);
  notify();
  return true;
}

/** Удаляет все записи области (книги) — одной операцией диапазона. */
export function recordRemoveScope(
  store: RecordStoreId,
  scopeKey: string,
  debounceMs: number = DOCUMENT_WRITE_DEBOUNCE_MS
): boolean {
  if (!driver || !recordsApi) return false;
  const map = recordValues.get(store);
  if (map) {
    for (const key of [...map.keys()]) {
      if (keyInScope(key, scopeKey)) map.delete(key);
    }
  }
  // Всё, что уже стоит в очереди на запись в этой области, перекрыто удалением:
  // иначе сброс сначала записал бы запись, а потом удалил всю область.
  for (const [id, entry] of recordPending) {
    if (entry.store === store && keyInScope(entry.key, scopeKey)) recordPending.delete(id);
  }
  const bookId = bookIdOfRecordKey(scopeKey);
  recordScopeRemovals.set(`${store}\u001f${scopeKey}`, {
    store,
    scopeKey,
    bookId,
    revision: currentBookRevision(bookId),
  });
  recordStamp += 1;
  scheduleFlush(debounceMs);
  notify();
  return true;
}

/** `true`, если есть что сбрасывать (индикатор записи и `flushStorage`). */
export function hasPendingWrites(): boolean {
  return (
    pending.size > 0 ||
    recordPending.size > 0 ||
    recordScopeRemovals.size > 0 ||
    deferredRemovals.size > 0
  );
}

/** Очередь сбросов: параллельные flush не должны читать одну очередь дважды. */
let flushChain: Promise<void> = Promise.resolve();

/**
 * Сбрасывает очередь записи в драйвер. Вызывается по таймеру, на `pagehide` /
 * `visibilitychange` и принудительно — перед закрытием/переключением книги.
 * При ошибке записи значения возвращаются в очередь, чтобы не потерять данные.
 *
 * Сбросы **сериализованы**: таймер, `pagehide` и явный вызов могут прийти
 * одновременно. Без очереди два flush прочитали бы и очистили одну и ту же
 * карту, и более старая запись перезаписала бы новую.
 */
export function flushMemoryCache(): Promise<void> {
  const run = flushChain.catch(() => {}).then(flushOnce);
  flushChain = run.catch(() => {});
  return run;
}

async function flushOnce(): Promise<void> {
  clearTimer();
  const active = driver;
  if (!active) {
    firstDirtyAt = null;
    return;
  }

  const kvBatch = Array.from(pending, ([key, value]) => ({ key, value }));
  const recordBatch = [...recordPending.values()];
  const scopes = [...recordScopeRemovals.values()];
  if (
    kvBatch.length === 0 &&
    recordBatch.length === 0 &&
    scopes.length === 0 &&
    deferredRemovals.size === 0
  ) {
    firstDirtyAt = null;
    // Очередь пуста: неудавшиеся записи либо уже перезаписаны, либо удалены.
    // Держать «Не сохранено» после этого — ложная тревога.
    if (lastError !== null) {
      lastError = null;
      flushFailureCount = 0;
      notify();
    }
    return;
  }

  // Очередь уже снята, но драйвер ещё не подтвердил запись: индикатор обязан
  // оставаться в «Сохранение…» и в этот зазор, иначе «Сохранено» появляется
  // до того, как данные реально легли на диск.
  flushing = true;
  notify();
  try {
    pending.clear();
    recordPending.clear();
    recordScopeRemovals.clear();
    firstDirtyAt = null;
    notify();

    let failure: unknown = null;
    // Ошибка именно записей книги: от неё зависит удаление старого монолита.
    let recordFailure: unknown = null;

    // KV-часть (настройки, индексы, журналы) — как раньше.
    if (kvBatch.length > 0) {
      const writes: StorageEntry[] = [];
      const removals: string[] = [];
      for (const entry of kvBatch) {
        if (entry.value === null) removals.push(entry.key);
        else writes.push({ key: entry.key, value: entry.value });
      }
      try {
        if (writes.length > 0) await active.setMany(writes);
        for (const key of removals) await active.remove(key);
      } catch (error) {
        failure = error;
        // Возвращаем неудачные записи в очередь — иначе данные молча потерялись бы.
        for (const entry of kvBatch) {
          if (pending.has(entry.key)) continue;
          if (entry.value === null) pending.set(entry.key, null);
          else if (values.get(entry.key) === entry.value) pending.set(entry.key, entry.value);
        }
      }
    }

    // Записи книги: каждый store — своим батчем, область — диапазоном.
    if (recordsApi && (recordBatch.length > 0 || scopes.length > 0)) {
      const puts = new Map<RecordStoreId, StorageEntry[]>();
      const removals = new Map<RecordStoreId, string[]>();
      for (const entry of recordBatch) {
        if (entry.value === null) {
          const list = removals.get(entry.store) ?? [];
          list.push(entry.key);
          removals.set(entry.store, list);
        } else {
          const list = puts.get(entry.store) ?? [];
          list.push({ key: entry.key, value: entry.value });
          puts.set(entry.store, list);
        }
      }

      const failedScopes: typeof scopes = [];
      const failedBookRevisions = new Map<string, number>();
      const noteFailedBook = (bookId: string, revision: number) => {
        failedBookRevisions.set(
          bookId,
          Math.max(failedBookRevisions.get(bookId) ?? 0, revision)
        );
      };

      // Области — первыми: «удалить книгу/главу, затем импортировать с тем же id»
      // должен закончиться новыми записями, а не удалением только что записанных.
      for (const scope of scopes) {
        try {
          await recordsApi.removeScope(scope.store, scope.scopeKey);
        } catch (error) {
          recordFailure = recordFailure ?? error;
          failedScopes.push(scope);
          noteFailedBook(scope.bookId, scope.revision);
        }
      }

      // Если удаление области не удалось, записи не пишем: иначе новая запись
      // осталась бы на диске, а повторное удаление области снесло бы её позже.
      if (!recordFailure) {
        try {
          for (const [store, entries] of puts) await recordsApi.putMany(store, entries);
          for (const [store, keys] of removals) await recordsApi.removeMany(store, keys);
        } catch (error) {
          recordFailure = error;
        }
      }

      if (recordFailure) {
        failure = failure ?? recordFailure;
        // Области, удалённые/перезаписанные, пока шла запись. Старые записи из них
        // не воскрешаем: иначе сбой квоты после удаления книги вернул бы её на диск.
        const pendingScopes = [...recordScopeRemovals.values()];
        for (const entry of recordBatch) {
          const id = pendingRecordId(entry.store, entry.key);
          if (recordPending.has(id)) continue;
          if (
            pendingScopes.some(
              scope => scope.store === entry.store && keyInScope(entry.key, scope.scopeKey)
            )
          ) {
            continue;
          }
          if (entry.value === null) {
            // Удаление нужно, только если запись всё ещё в памяти; если её уже
            // вернули/перезаписали — не удаляем более новое.
            if (recordValues.get(entry.store)?.has(entry.key)) {
              recordPending.set(id, entry);
              noteFailedBook(entry.bookId, entry.revision);
            }
          } else if (recordValues.get(entry.store)?.get(entry.key) === entry.value) {
            // Значение в памяти совпадает с неудавшимся — значит, более новой
            // записи нет и повтор безопасен. Иначе новее уже в `recordPending`.
            recordPending.set(id, entry);
            noteFailedBook(entry.bookId, entry.revision);
          }
        }
        // Возвращаем только неудавшиеся области: успешные повторять нельзя —
        // они снесли бы записи, записанные после них.
        for (const scope of failedScopes) {
          recordScopeRemovals.set(`${scope.store}\u001f${scope.scopeKey}`, scope);
        }
        for (const [bookId, revision] of failedBookRevisions) {
          setBookWriteError(bookId, recordFailure, revision);
        }
      } else {
        // Записи книги подтверждены: снимаем только ошибки не новее этой ревизии.
        // Ошибки других книг и чужие настройки остаются нетронутыми.
        const confirmed = new Map<string, number>();
        for (const entry of recordBatch) {
          confirmed.set(
            entry.bookId,
            Math.max(confirmed.get(entry.bookId) ?? 0, entry.revision)
          );
        }
        for (const scope of scopes) {
          confirmed.set(
            scope.bookId,
            Math.max(confirmed.get(scope.bookId) ?? 0, scope.revision)
          );
        }
        for (const [bookId, revision] of confirmed) {
          confirmBookWrite(bookId, revision);
        }
      }
    }

    // Старый монолит книги удаляем только теперь: записи уже на диске, и сбой
    // удаления не может оставить книгу без обеих копий.
    if (
      deferredRemovals.size > 0 &&
      !recordFailure &&
      recordPending.size === 0 &&
      recordScopeRemovals.size === 0
    ) {
      for (const key of [...deferredRemovals]) {
        try {
          await active.remove(key);
          deferredRemovals.delete(key);
        } catch (error) {
          failure = failure ?? error;
        }
      }
    }

    if (failure) {
      lastError = failure;
      // Транзиентный сбой не должен ждать следующей записи, но бесконечный цикл
      // при полной квоте тоже не нужен: три попытки, дальше — по событию/записи.
      flushFailureCount += 1;
      if (flushFailureCount <= 3) scheduleFlush(2000 * flushFailureCount);
    } else {
      lastError = null;
      lastFlushAt = Date.now();
      flushFailureCount = 0;
    }
    notify();
  } finally {
    flushing = false;
    notify();
  }
}
