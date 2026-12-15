/**
 * Ленивый журнал версий.
 *
 * Снимки — самая тяжёлая часть книги (пять срезов на каждую главу, у самого
 * старого — полный текст), поэтому в стартовый пейлоад они не едут:
 * `hydrateCache`/`hydrateRecords` читают только `books`, `chapters`, `entities`.
 * Цепочка поднимается по требованию — диалог истории или откат версии, — и после
 * чтения живёт в общем record-кэше.
 *
 * Порядок цепочки задаёт `timestamp` среза (каждый новый срез новее предыдущего),
 * а сохранённый `order` разрешает совпадение времени — так срез можно дописать,
 * не переписывая соседей.
 */
import type { VersionSnapshot } from '../../types/book';
import { HISTORY_LIMIT, materializeSnapshot } from '../chapterHistory';
import { chapterRecordKey, decodeRecordKey, keyInScope } from './recordKeys';
import { getRecordApi, mergeRecords, recordScopeEntries } from './memoryCache';

/** Какие цепочки уже подняты из драйвера (дёшево, живёт в памяти вкладки). */
const loadedScopes = new Set<string>();

function scopeKeyOf(bookId: string, chapterId: string): string {
  return chapterRecordKey(bookId, chapterId);
}

/**
 * Разбор записи среза: `{ snapshot, order }`. Голый `VersionSnapshot` (запись
 * прошлой сборки) тоже читается — иначе журнал показал бы «версия недоступна».
 */
function parseSnapshot(raw: string): { snapshot: VersionSnapshot; order: number } | null {
  try {
    const parsed = JSON.parse(raw) as VersionSnapshot | { snapshot?: VersionSnapshot; order?: number };
    if (parsed && typeof parsed === 'object' && 'snapshot' in parsed) {
      const snapshot = (parsed as { snapshot?: VersionSnapshot }).snapshot;
      return snapshot ? { snapshot, order: (parsed as { order?: number }).order ?? 0 } : null;
    }
    return { snapshot: parsed as VersionSnapshot, order: 0 };
  } catch {
    return null;
  }
}

function parseChain(bookId: string, chapterId: string): VersionSnapshot[] {
  const scopeKey = scopeKeyOf(bookId, chapterId);
  const stored: { snapshot: VersionSnapshot; order: number }[] = [];
  for (const entry of recordScopeEntries('snapshots', scopeKey)) {
    if (!keyInScope(entry.key, scopeKey) || decodeRecordKey(entry.key).length < 3) continue;
    const item = parseSnapshot(entry.value);
    if (item) stored.push(item);
  }
  // Самая новая версия — первой: `materializeSnapshot` читает патчи «вниз».
  stored.sort((a, b) => b.snapshot.timestamp - a.snapshot.timestamp || a.order - b.order);
  const full = stored.map(item => item.snapshot);
  const limited = full.slice(0, HISTORY_LIMIT);
  // Если в хранилище больше срезов, чем лимит, самый старый из оставшихся может
  // быть патчем без baseline (его baseline отрезан). Материализуем его здесь,
  // пока полная цепочка ещё в руках, — иначе диалог покажет «версия недоступна».
  const oldest = limited[limited.length - 1];
  if (oldest && typeof oldest.content !== 'string') {
    const text = materializeSnapshot(full, oldest.id);
    if (text !== null) {
      limited[limited.length - 1] = { ...oldest, content: text, patch: undefined };
    }
  }
  return limited;
}

/**
 * Снимки главы: сначала из кэша (после первого чтения), иначе — из драйвера.
 * Пустой массив означает «журнала нет», а не «не удалось прочитать».
 */
export async function readChapterSnapshots(
  bookId: string,
  chapterId: string
): Promise<VersionSnapshot[]> {
  const scopeKey = scopeKeyOf(bookId, chapterId);
  if (!loadedScopes.has(scopeKey)) {
    const api = getRecordApi();
    if (api) {
      try {
        // Читаем только срезы этой главы: `list('snapshots')` тянул всю историю
        // всех книг библиотеки, хотя диалогу нужна одна цепочка.
        const entries = api.listScope
          ? await api.listScope('snapshots', scopeKey)
          : (await api.list('snapshots')).filter(entry => keyInScope(entry.key, scopeKey));
        mergeRecords({ snapshots: entries });
      } catch {
        // Не помечаем цепочку загруженной: иначе «сбой чтения» навсегда стал бы
        // «журнала нет» и бэкап молча выгрузил бы только хвост.
        return parseChain(bookId, chapterId);
      }
    }
    loadedScopes.add(scopeKey);
  }
  return parseChain(bookId, chapterId);
}

/** Сброс между тестами/сессиями: что уже поднимали, забываем. */
export function resetSnapshotStore(): void {
  loadedScopes.clear();
}
