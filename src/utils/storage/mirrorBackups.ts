/**
 * Кольцевые копии рукописи: последние три JSON на книгу.
 *
 * Копии — не «ещё одно хранилище книги», а спасательный круг: если правка
 * испортила главу, рядом с зеркалом лежит снимок на момент завершения главы.
 * Кольцо живёт в `orichalc-logos/backups/<bookId>/<ISO>.json`; имена
 * сортируемы лексикографически, поэтому «последние три» — это последние три
 * строки в отсортированном списке, без чтения метаданных.
 *
 * Удаление старых идёт **до** записи новой: при обрыве посередине в кольце
 * останется меньше копий, но никогда — больше `keep`.
 */
import { openBackupsDir, openMirrorRoot, writeFileAtomic } from './mirrorWriter';
import { readOpfsRoot } from './mirrorSupport';
import type { MirrorDirHandle } from './mirrorTypes';

/** Сколько копий храним на книгу. */
export const RING_BACKUP_KEEP = 3;

/** Одна копия: имя файла и время, вытащенное из имени. */
interface RingBackupEntry {
  name: string;
  at: number;
}

/** Место хранения кольца. В приложении — каталог OPFS, в тестах — фейк. */
export interface RingBackupTarget {
  list(bookId: string): Promise<string[]>;
  write(bookId: string, name: string, content: string): Promise<void>;
  remove(bookId: string, name: string): Promise<void>;
}

/** Состояние кольца для плашки «История копий: N из 3». */
export interface RingHistory {
  entries: RingBackupEntry[];
  lastAt: number | null;
  limit: number;
}

const BACKUP_SUFFIX = '.json';

const histories = new Map<string, RingHistory>();
const listeners = new Set<(bookId: string, history: RingHistory) => void>();

/** Имя копии: ISO-время без символов, запрещённых в именах файлов. */
export function backupFileName(at: number): string {
  return `${new Date(at).toISOString().replace(/[:.]/g, '-')}${BACKUP_SUFFIX}`;
}

/** Время из имени копии; `null` — файл кольца не наш. */
export function backupTime(name: string): number | null {
  if (!name.endsWith(BACKUP_SUFFIX)) return null;
  const stamp = name.slice(0, -BACKUP_SUFFIX.length);
  // Обратная замена: `2026-10-30T14-32-05-123Z` → ISO с `:` и `.`.
  const iso = stamp.replace(
    /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/,
    '$1T$2:$3:$4.$5Z'
  );
  const at = Date.parse(iso);
  return Number.isFinite(at) ? at : null;
}

/** Имена копий по возрастанию времени: старые первыми, мусор отбрасывается. */
export function sortBackupNames(names: string[]): string[] {
  return names
    .map(name => ({ name, at: backupTime(name) }))
    .filter((entry): entry is RingBackupEntry => entry.at !== null)
    .sort((a, b) => a.at - b.at)
    .map(entry => entry.name);
}

function publishHistory(bookId: string, names: string[], keep: number): RingHistory {
  const entries = sortBackupNames(names)
    .slice(-keep)
    .map(name => ({ name, at: backupTime(name) as number }))
    .reverse();
  const history: RingHistory = {
    entries,
    lastAt: entries[0]?.at ?? null,
    limit: keep,
  };
  histories.set(bookId, history);
  for (const listener of [...listeners]) listener(bookId, history);
  return history;
}

/** Последнее известное состояние кольца книги (обновляется записями и чтениями). */
export function getRingHistory(bookId: string): RingHistory {
  return histories.get(bookId) ?? { entries: [], lastAt: null, limit: RING_BACKUP_KEEP };
}

/** Подписка на состояние колец (плашка обновляется без перезагрузки). */
export function subscribeRingHistory(
  listener: (bookId: string, history: RingHistory) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Сброс между тестами и при смене рабочего пространства. */
export function resetRingHistory(): void {
  histories.clear();
}

/**
 * Освободить место под новую копию. Возвращает удалённые и оставленные имена —
 * это же и есть проверяемое поведение кольца.
 */
export async function rotateRing(
  target: RingBackupTarget,
  bookId: string,
  keep = RING_BACKUP_KEEP
): Promise<{ removed: string[]; kept: string[] }> {
  const names = sortBackupNames(await target.list(bookId));
  const limit = Math.max(0, keep - 1);
  const removed = names.slice(0, Math.max(0, names.length - limit));
  const kept = names.slice(Math.max(0, names.length - limit));
  for (const name of removed) await target.remove(bookId, name);
  return { removed, kept };
}

/** Записать копию, предварительно освободив место в кольце. */
export async function writeRingBackup(
  target: RingBackupTarget,
  bookId: string,
  content: string,
  at = Date.now(),
  keep = RING_BACKUP_KEEP
): Promise<{ name: string; removed: string[]; history: RingHistory }> {
  const { removed, kept } = await rotateRing(target, bookId, keep);
  const name = backupFileName(at);
  await target.write(bookId, name, content);
  const history = publishHistory(bookId, [...kept, name], keep);
  return { name, removed, history };
}

/** Прочитать кольцо книги (и обновить состояние для плашки). */
export async function listRingBackups(
  target: RingBackupTarget,
  bookId: string,
  keep = RING_BACKUP_KEEP
): Promise<RingHistory> {
  const names = await target.list(bookId);
  return publishHistory(bookId, names, keep);
}

/**
 * Кольцо в OPFS приложения. Каталог создаётся по требованию: если зеркало
 * выключено, `null` вернётся раньше, чем появится пустая папка.
 */
export function createOpfsRingTarget(): RingBackupTarget {
  return createDirectoryRingTarget(async bookId => {
    const root = await readOpfsRoot();
    if (!root) return null;
    const mirrorRoot = await openMirrorRoot(root);
    return openBackupsDir(mirrorRoot, bookId);
  });
}

/** Кольцо в каталоге OPFS: `<backups>/<bookId>/<ISO>.json`. */
function createDirectoryRingTarget(
  resolveDir: (bookId: string) => Promise<MirrorDirHandle | null>
): RingBackupTarget {
  return {
    async list(bookId) {
      const dir = await resolveDir(bookId);
      if (!dir?.entries) return [];
      const names: string[] = [];
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === 'file' && name.endsWith('.json')) names.push(name);
      }
      return names;
    },
    async write(bookId, name, content) {
      const dir = await resolveDir(bookId);
      if (!dir) throw new Error('каталог копий недоступен');
      await writeFileAtomic(dir, name, content);
    },
    async remove(bookId, name) {
      const dir = await resolveDir(bookId);
      if (!dir) return;
      await dir.removeEntry(name).catch(() => undefined);
    },
  };
}
