/**
 * Ключи нормализованных записей.
 *
 * В IndexedDB ключ составной (`[bookId, chapterId]`, `[bookId, chapterId,
 * snapshotId]`) — по первому элементу работает диапазонное удаление книги. В
 * памяти и в KV-эмуляции та же тройка кодируется одной строкой через
 * `\u001f`: разделитель не встречается в id, поэтому разбор однозначен.
 */
export const RECORD_KEY_SEPARATOR = '\u001f';

/** Верхняя граница диапазона IDB (`[bookId]`..`[bookId, MAX]`). */
export const RECORD_SCOPE_MAX = '\uffff';

/** Префикс KV-эмуляции записей у драйверов без нативной поддержки. */
export const RECORD_EMULATION_PREFIX = '\u0000record\u001f';

export function encodeRecordKey(parts: readonly string[]): string {
  return parts.join(RECORD_KEY_SEPARATOR);
}

export function decodeRecordKey(key: string): string[] {
  return key.split(RECORD_KEY_SEPARATOR);
}

/** Ключ шапки/Библии книги — сам id книги. */
export function bookRecordKey(bookId: string): string {
  return bookId;
}

/** Ключ записи главы: `[bookId, chapterId]`. */
export function chapterRecordKey(bookId: string, chapterId: string): string {
  return encodeRecordKey([bookId, chapterId]);
}

/** Ключ снимка версии: `[bookId, chapterId, snapshotId]`. */
export function snapshotRecordKey(bookId: string, chapterId: string, snapshotId: string): string {
  return encodeRecordKey([bookId, chapterId, snapshotId]);
}

/**
 * Ключ вложения: `[bookId, assetId]`. Второй элемент ровно один, поэтому
 * область книги (`[bookId]`..`[bookId, MAX]`) удаляется тем же диапазоном, что
 * у глав, а id вложения не может «наткнуться» на id главы.
 */
export function assetRecordKey(bookId: string, assetId: string): string {
  return encodeRecordKey([bookId, assetId]);
}

/** Относится ли ключ к области `scopeKey` (книге). */
export function keyInScope(key: string, scopeKey: string): boolean {
  return key === scopeKey || key.startsWith(`${scopeKey}${RECORD_KEY_SEPARATOR}`);
}

/** Полный ключ KV-эмуляции для записи. */
export function emulatedRecordKvKey(store: string, key: string): string {
  return `${RECORD_EMULATION_PREFIX}${store}${RECORD_KEY_SEPARATOR}${key}`;
}

/** Начинается ли KV-ключ с префикса записей (для фильтра гидратации). */
export function isRecordEmulationKey(key: string): boolean {
  return key.startsWith(RECORD_EMULATION_PREFIX);
}
