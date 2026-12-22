import { Book, BookMetadata, type Chapter } from '../types/book';
import { bookKey, STORAGE_KEYS } from './storageKeys';
import {
  getJSON,
  getString,
  remove,
  setJSON,
  sizeBytes,
  trySetString,
  DOCUMENT_WRITE_DEBOUNCE_MS,
} from './localStore';
import { hasChapterSummaries } from './bookSummary';
import { bookVolume } from './volumeCounters';
import { bookForm, normalizeBookForm, normalizeBookKind } from '../data/workTypes';
import { errorMessage } from './jsonValue';
import { reportError } from './errorReporter';
// Явный `/index`: рядом лежит одноимённый файл `storage.ts` (фасад книг), и
// «./storage» разрешился бы в него самого.
import {
  beginBookWrite,
  confirmBookWrite,
  getStorageBackend,
  getStorageInitResult,
  getPersistError,
  reportCacheWriteError,
  storageEstimate,
  subscribeMemoryCache,
  type DriverId,
} from './storage/index';
import { isRecordCacheActive } from './storage/memoryCache';
import {
  assembleBook,
  hasBookRecords,
  invalidateAssembledBook,
  isBookAssembleCorrupt,
} from './storage/bookAssembler';
export { getBookAssembleIssues } from './storage/bookAssembler';
import { removeBookRecords, writeBookRecords } from './storage/bookPersistence';
import { readChapterSnapshots } from './storage/snapshotStore';

/**
 * Фасад хранения книг: индекс для менеджера проектов + документы `book_<id>`.
 *
 * Все записи идут через `localStore` → синхронный in-memory кэш → драйвер
 * (IndexedDB/localStorage), поэтому этот модуль одинаково работает с любым
 * бэкендом. Здесь же считается статус хранилища: он **кэшируется** и обновляется
 * на boot/по запросу, а не на каждую мутацию (иначе квота считалась бы на каждый
 * символ текста).
 */

/**
 * Версия формы записи индекса. Записи без неё (сохранённые до появления
 * `completedAt`/`hasSummaries` — v2, `storyCount` — v3, объём из текста вместо
 * `Chapter.wordCount` — v5) один раз достраиваются из документов на boot: чтение
 * идёт из in-memory кэша, поэтому список остаётся мгновенным.
 */
export const BOOK_INDEX_VERSION = 6;

export interface StorageStatus {
  usedKb: number;
  availablePercent: number;
  isNearQuota: boolean;
  bookCount: number;
  /** Реальная квота браузера (КБ), если бэкенд умеет её оценивать. */
  quotaKb?: number;
  /**
   * Занято байт **по оценке браузера** — это весь origin: наши записи плюс
   * чужие ключи, сервис-воркеры и кэши. Источник для доли от квоты.
   *
   * КБ-поля остаются: на них построены проценты и порог `isNearQuota`, и
   * пересчитывать их из байтов на каждом рендере незачем.
   */
  usedBytes: number;
  /**
   * Занято байт **данными приложения** — сумма наших записей по реестру ключей.
   *
   * Зачем отдельное поле: индикатор в «Проектах» показывал объём origin, и автор
   * видел 324 КБ, которых в книге нет (их занимали чужие ключи и кэши). Цифра
   * приложения — это то, что автор может уменьшить сам: убрать черновик, сжать
   * вложение. Оценка origin уезжает в подсказку.
   */
  appBytes: number;
  /** Квота браузера в байтах, если бэкенд умеет её оценивать. */
  quotaBytes?: number;
  /** Активный бэкенд — показывается в плашке «Локальное хранилище». */
  backend?: DriverId;
}

/** Оценка лимита для бэкендов без `estimate()` (исторический лимит localStorage). */
const FALLBACK_LIMIT_KB = 5120;

const DEFAULT_STATUS: StorageStatus = {
  usedKb: 0,
  availablePercent: 100,
  isNearQuota: false,
  bookCount: 0,
  usedBytes: 0,
  appBytes: 0,
};

function isQuotaError(error: unknown): boolean {
  const e = error as { name?: string; message?: string } | undefined;
  return (
    e?.name === 'QuotaExceededError' ||
    e?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    Boolean(e?.message && e.message.includes('quota'))
  );
}

const STORAGE_QUOTA_MESSAGE =
  'Хранилище браузера заполнено! Рекомендуется экспортировать книги в JSON и удалить старые черновики.';

/** Человекочитаемое описание ошибки записи (для плашки и тостов). */
export function describeStorageError(error: unknown): { isQuotaExceeded: boolean; message: string } {
  if (isQuotaError(error)) return { isQuotaExceeded: true, message: STORAGE_QUOTA_MESSAGE };
  const message = (error as { message?: string } | undefined)?.message;
  return { isQuotaExceeded: false, message: message || 'Не удалось сохранить данные' };
}

/* ------------------------------------------------------------------ */
/* Индекс книг                                                         */
/* ------------------------------------------------------------------ */

/**
 * Терпимое чтение индекса.
 *
 *  - `kind` у записей до его появления нормализуется в `'book'`;
 *  - `hasSummaries` у legacy-записей неизвестно → считаем `true`, чтобы действие
 *    «Саммари произведения» осталось доступным (диалог сам покажет, что саммари
 *    собирать не из чего). Точное значение появляется при ближайшей записи книги
 *    или при `backfillBookIndex()`.
 */
function normalizeMeta(meta: BookMetadata): BookMetadata {
  const kind = normalizeBookKind(meta.kind);
  return {
    ...meta,
    kind,
    form: meta.form
      ? normalizeBookForm(meta.form)
      : kind === 'story'
        ? 'story'
        : kind === 'collection'
          ? 'collection'
          : 'novel',
    hasSummaries: typeof meta.hasSummaries === 'boolean' ? meta.hasSummaries : true,
    ...(typeof meta.storyCount === 'number' ? { storyCount: meta.storyCount } : {}),
    ...(meta.wizardDraft && typeof meta.wizardDraft.step === 'number'
      ? { wizardDraft: meta.wizardDraft }
      : {}),
    // Признак обложки — необязательный: у записей до v6 его нет, и карточка
    // просто не готовит место под превью до `backfillBookIndex()`.
    ...(meta.hasCover ? { hasCover: true } : {}),
  };
}

export function getBookList(): BookMetadata[] {
  const list = getJSON<BookMetadata[]>(STORAGE_KEYS.booksIndex);
  if (!Array.isArray(list)) {
    if (getString(STORAGE_KEYS.booksIndex) !== null) {
      console.error('Failed to read books index from storage');
    }
    return [];
  }
  return list.map(normalizeMeta);
}

/**
 * Разбор индекса мемоизируется по его сырой строке: `saveBookToStorage` читает
 * список на каждое сохранение, а пересобирать его из JSON каждый раз незачем.
 * Внешняя правка индекса меняет строку — кэш сам инвалидируется.
 */
interface BookIndexSnapshot {
  raw: string | null;
  list: BookMetadata[];
}
let indexSnapshot: BookIndexSnapshot | null = null;

function readBookIndex(): BookIndexSnapshot {
  const raw = getString(STORAGE_KEYS.booksIndex);
  if (indexSnapshot?.raw === raw) return indexSnapshot;
  const snapshot = { raw, list: getBookList() };
  indexSnapshot = snapshot;
  return snapshot;
}

function saveBookList(list: BookMetadata[]): boolean {
  indexSnapshot = null;
  if (!setJSON(STORAGE_KEYS.booksIndex, list)) {
    console.error('Failed to save books index');
    return false;
  }
  return true;
}

/**
 * Подпись записи индекса: дешёвые поля книги без объёма глав. Массив `chapters`
 * сравнивается отдельно по ссылке (объём считается только при его замене).
 */
function bookIndexSignature(book: Book): string {
  return JSON.stringify([
    book.title,
    book.genre,
    book.synopsis,
    book.kind,
    book.stories?.length ?? 0,
    book.createdAt,
    book.updatedAt,
    book.completedAt ?? null,
    book.wizardDraft?.step ?? null,
    book.wizardDraft?.savedAt ?? null,
    book.cover?.assetId ?? null,
  ]);
}

interface BookIndexEntryCache {
  signature: string;
  /** Ссылка на главы: объём пересчитывается только при замене списка. */
  chapters: Chapter[];
  /** Готовая запись индекса для книги — сравнение дешевле записи всего индекса. */
  metaJson: string;
  /** Индекс на момент записи: чужое изменение не должно считаться «нашим». */
  indexRaw: string | null;
}

const indexEntries = new Map<string, BookIndexEntryCache>();

/** Запись индекса для книги: ровно те поля, что нужны карточке списка. */
function buildBookIndexEntry(book: Book): BookMetadata {
  // Объём считает `bookVolume` — та же функция, что в рабочей зоне и аналитике:
  // там, где `Chapter.wordCount` не проставлен (импорт, старые записи), слова
  // берутся из текста, иначе карточка показывала «0 слов» у главы с текстом.
  const volume = bookVolume(book.chapters);
  const totalWords = volume.words;
  const totalChars = volume.chars;
  return {
    id: book.id,
    title: book.title,
    genre: book.genre,
    synopsis: book.synopsis,
    kind: normalizeBookKind(book.kind),
    form: bookForm(book),
    ...(book.seriesId ? { seriesId: book.seriesId } : {}),
    chapterCount: book.chapters.length,
    ...(book.stories?.length ? { storyCount: book.stories.length } : {}),
    totalWords,
    totalChars,
    createdAt: book.createdAt,
    updatedAt: book.updatedAt,
    ...(book.completedAt ? { completedAt: book.completedAt } : {}),
    // Незавершённая настройка видна карточке без чтения документа книги.
    ...(book.wizardDraft
      ? { wizardDraft: { step: book.wizardDraft.step, savedAt: book.wizardDraft.savedAt } }
      : {}),
    hasSummaries: hasChapterSummaries(book),
    // Картинку в индекс не кладём: там только факт «обложка есть». Байты
    // читаются лениво из `assets` (`hooks/useCoverTile.ts`).
    ...(book.cover?.assetId ? { hasCover: true } : {}),
    indexVersion: BOOK_INDEX_VERSION,
  };
}

/**
 * Достраивает записи индекса, сохранённые до `BOOK_INDEX_VERSION`: карточки
 * берут `completedAt`/`hasSummaries` из индекса, а не читают документы книг.
 * Чтение идёт из in-memory кэша (драйвер уже гидрирован), поэтому разовый проход
 * по библиотеке дешёвый. Возвращает число обновлённых записей.
 */
export function backfillBookIndex(): number {
  const list = getBookList();
  let updated = 0;
  const next = list.map(meta => {
    if (meta.indexVersion === BOOK_INDEX_VERSION) return meta;
    const book = getBookById(meta.id);
    if (!book) return meta;
    updated += 1;
    return buildBookIndexEntry(book);
  });
  if (updated > 0) saveBookList(next);
  return updated;
}

/* ------------------------------------------------------------------ */
/* Документы книг                                                      */
/* ------------------------------------------------------------------ */

/**
 * Синхронное чтение книги (из кэша). Открытая книга живёт в сторах, а этот
 * путь нужен миграциям, импорту и сервисным обработчикам.
 *
 * Книга собирается из нормализованных записей (`bookAssembler`); старый документ
 * `book_<id>` — путь отката только для книг, у которых ещё нет ни одной записи.
 */
export function getBookById(id: string): Book | null {
  const assembled = assembleBook(id);
  if (assembled) return assembled;
  // Повреждённые записи не маскируем старым монолитом: книга выглядела бы
  // нормальной, а следующее сохранение перезаписало бы сырые данные.
  if (isBookAssembleCorrupt(id)) return null;
  // Шапка может не записаться/оказаться битой уже после записи глав. Тогда
  // возврат к устаревшему монолиту воскресил бы старые правки.
  if (hasBookRecords(id)) return null;

  const raw = getString(bookKey(id));
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as Book;
  } catch (error) {
    reportError(error, 'storage:readBook', { silent: true });
    return null;
  }
}

/**
 * Асинхронное чтение закрытой книги: ждёт гидратацию хранилища и только потом
 * читает кэш. Нужно действиям, которые работают с книгами, не открытыми в UI
 * (быстрый экспорт, саммари, мастер переноса) — там асинхронность бесплатна и
 * заодно готова к файловому драйверу exe-сборки.
 */
export async function readBookById(id: string): Promise<Book | null> {
  return getBookById(id);
}

interface SaveResult {
  success: boolean;
  error?: string;
  isQuotaExceeded?: boolean;
  /** `true`, если запись принята кэшем и уйдёт в драйвер отложенно. */
  deferred?: boolean;
}

/**
 * Индекс книг: карточка списка читает только его, без документов книг.
 *
 * Индекс — одна строка JSON, поэтому физически он переписывается целиком; но
 * саму строку и пересчёт объёма книги можно не трогать, если запись книги не
 * изменилась. Это убирает запись индекса из горячего пути правки одной главы.
 */
function updateBookIndex(book: Book): void {
  const index = readBookIndex();
  const signature = bookIndexSignature(book);
  const cached = indexEntries.get(book.id);
  const present = index.list.some(meta => meta.id === book.id);

  if (
    present &&
    cached &&
    cached.indexRaw === index.raw &&
    cached.chapters === book.chapters &&
    cached.signature === signature
  ) {
    return;
  }

  const meta = buildBookIndexEntry(book);
  const metaJson = JSON.stringify(meta);
  if (present && cached && cached.indexRaw === index.raw && cached.metaJson === metaJson) {
    // Запись та же (например, изменился только объект книги): индекс не пишем.
    indexEntries.set(book.id, {
      signature,
      chapters: book.chapters,
      metaJson,
      indexRaw: index.raw,
    });
    return;
  }

  const list = index.list.slice();
  const at = list.findIndex(b => b.id === book.id);
  if (at >= 0) list[at] = meta;
  else list.unshift(meta);
  if (!saveBookList(list)) return;

  indexEntries.set(book.id, {
    signature,
    chapters: book.chapters,
    metaJson,
    // После записи строка индекса уже обновилась и в кэше, и на диске.
    indexRaw: getString(STORAGE_KEYS.booksIndex),
  });
}

/**
 * Записать книгу.
 *
 * Основной путь — нормализованные записи (`storage/bookPersistence.ts`): правка
 * одной главы пишет одну запись главы, а не весь документ. Пока записей нет
 * (юнит-тесты и ранний код до `initStorage`), работает прежний монолитный
 * документ `book_<id>`.
 */
export function saveBookToStorage(book: Book): SaveResult {
  const revision = beginBookWrite(book.id);
  const init = getStorageInitResult();
  if (init?.degraded === 'storage-unreadable') {
    const error =
      init.error ||
      'Хранилище не прочитано. Запись остановлена, чтобы не перезаписать книги.';
    reportCacheWriteError(new Error(error), { bookId: book.id, revision });
    return {
      success: false,
      error,
    };
  }
  if (isRecordCacheActive()) {
    try {
      writeBookRecords(book);
    } catch (error: unknown) {
      // Запись не попала даже в отложенную очередь: без явного сигнала
      // индикатор главы назвал бы её «Сохранено».
      reportCacheWriteError(error, { bookId: book.id, revision });
      const info = describeStorageError(error);
      return { success: false, isQuotaExceeded: info.isQuotaExceeded, error: info.message };
    }
    // Монолит `book_<id>` здесь не удаляем: `writeBookRecords` уже отложил его
    // удаление до успешной записи записей (`cacheRemoveAfterRecords`). Немедленное
    // удаление снимало бы последний рубеж при сбое квоты или закрытии вкладки.
    invalidateAssembledBook(book.id);
    updateBookIndex(book);
    return { success: true, deferred: true };
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(book);
  } catch (error: unknown) {
    reportCacheWriteError(error, { bookId: book.id, revision });
    return {
      success: false,
      error: `Ошибка сохранения: ${errorMessage(error, 'Неизвестная ошибка')}`,
    };
  }

  // Документ книги пишется отложенно (дебаунс больше, чем у метаданных): во время
  // набора текста главы в хранилище уходит только последнее состояние.
  const written = trySetString(bookKey(book.id), serialized, 'local', DOCUMENT_WRITE_DEBOUNCE_MS);
  if (!written.ok) {
    reportCacheWriteError(written.error, { bookId: book.id, revision });
    const info = describeStorageError(written.error);
    return { success: false, isQuotaExceeded: info.isQuotaExceeded, error: info.message };
  }

  confirmBookWrite(book.id, revision);
  updateBookIndex(book);
  return { success: true, deferred: written.deferred };
}

export function deleteBookFromStorage(id: string): void {
  if (isRecordCacheActive()) removeBookRecords(id);
  // Документ удаляем всегда: иначе книга «воскреснет» через путь чтения.
  remove(bookKey(id));
  invalidateAssembledBook(id);
  saveBookList(getBookList().filter(b => b.id !== id));
}

/**
 * Дочитать полные журналы версий. В документе из записей у главы только «хвост»
 * цепочки: снимки живут отдельными записями и читаются лениво, а бэкап обязан
 * быть полным. Возвращает новые объекты книг — кэш сборки не мутируется.
 */
export async function withBookHistories(books: Book[]): Promise<Book[]> {
  return Promise.all(
    books.map(async book => {
      const chapters = await Promise.all(
        book.chapters.map(async chapter => {
          const have = chapter.contentHistory?.length ?? 0;
          if ((chapter.historyCount ?? have) <= have) return chapter;
          const chain = await readChapterSnapshots(book.id, chapter.id);
          return chain.length > 0 ? { ...chapter, contentHistory: chain } : chapter;
        })
      );
      return { ...book, chapters };
    })
  );
}

/* ------------------------------------------------------------------ */
/* Статус хранилища                                                    */
/* ------------------------------------------------------------------ */

let statusCache: StorageStatus = { ...DEFAULT_STATUS };
let statusLoaded = false;
const statusListeners = new Set<(status: StorageStatus) => void>();

function publishStatus(next: StorageStatus): StorageStatus {
  statusCache = next;
  statusLoaded = true;
  for (const listener of [...statusListeners]) listener(next);
  return next;
}

/** Подписка UI на обновление статуса (квота не пересчитывается в мутациях). */
export function subscribeStorageStatus(listener: (status: StorageStatus) => void): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

/** Последняя известная оценка (синхронно, из кэша статуса). */
export function getStorageStatus(): StorageStatus {
  return statusLoaded ? statusCache : calculateStorageStatus();
}

/**
 * Пересчитывает статус: реальные `usage/quota` из `navigator.storage.estimate()`
 * (для IndexedDB), иначе — оценка по размеру строк в кэше. Вызывается на boot,
 * по явному запросу и после ошибки записи.
 */
export async function refreshStorageStatus(): Promise<StorageStatus> {
  const estimate = await storageEstimate();
  const bookCount = getBookList().length;
  // Данные приложения — сумма наших записей; оценка origin — то, что вернул
  // браузер (включая чужие ключи и кэши). Индикатор показывает первое.
  const appBytes = sizeBytes();
  const usedBytes = estimate ? estimate.usage : appBytes;
  const quotaBytes = estimate && estimate.quota > 0 ? estimate.quota : undefined;
  const usedKb = Math.round(usedBytes / 1024);
  const quotaKb = quotaBytes !== undefined ? Math.round(quotaBytes / 1024) : undefined;
  const limitKb = quotaKb ?? FALLBACK_LIMIT_KB;
  const percent = Math.min(100, Math.round((usedKb / Math.max(1, limitKb)) * 100));
  return publishStatus({
    usedKb,
    availablePercent: Math.max(0, 100 - percent),
    isNearQuota: percent > 80,
    bookCount,
    quotaKb,
    usedBytes,
    appBytes,
    quotaBytes,
    backend: getStorageBackend() ?? undefined,
  });
}

/** Синхронный расчёт по размеру кэша — без обращения к драйверу. */
function calculateStorageStatus(): StorageStatus {
  // Без `estimate()` оценка origin и данные приложения — одно и то же значение:
  // других источников у нас нет.
  const appBytes = sizeBytes();
  const usedBytes = appBytes;
  const usedKb = Math.round(usedBytes / 1024);
  const percent = Math.min(100, Math.round((usedKb / FALLBACK_LIMIT_KB) * 100));
  return {
    usedKb,
    availablePercent: Math.max(0, 100 - percent),
    isNearQuota: percent > 80,
    bookCount: getBookList().length,
    usedBytes,
    appBytes,
    backend: getStorageBackend() ?? undefined,
  };
}

let lastReportedError: unknown = null;

/**
 * Ошибки **отложенной** записи (квота, недоступный диск) приходят из очереди
 * драйвера, а не из синхронного вызова. Сторы подписываются здесь, чтобы плашка
 * «хранилище почти заполнено» работала и с отложенной записью.
 */
export function subscribeStoragePersistErrors(
  listener: (info: { isQuotaExceeded: boolean; message: string }) => void
): () => void {
  return subscribeMemoryCache(() => {
    const error = getPersistError();
    if (error === lastReportedError) return;
    lastReportedError = error;
    if (!error) return;
    listener(describeStorageError(error));
  });
}
