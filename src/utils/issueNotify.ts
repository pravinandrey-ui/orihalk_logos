import { getString, setString } from './localStore';
import { STORAGE_KEYS } from './storageKeys';

/**
 * Тумблеры уведомлений о причинах — предпочтение устройства, а не данные книги.
 *
 * Почему не поле `Book`: тумблер не должен требовать миграции книг, не должен
 * уезжать в бэкап и не меняет документ произведения. Цена решения — настройка
 * не переезжает на другое устройство; это осознанный выбор (см. `NEVER_BACKUP`
 * и `docs/STORAGE.md`), а не недосмотр.
 *
 * Две независимые области: книга (гасит бейдж рабочей зоны целиком) и глава
 * (гасит бейдж только для неё). Реестр причин в «Аналитике» тумблеры не
 * отключают — он остаётся доступным всегда.
 */

export interface IssueNotifyPrefs {
  /** Книги, для которых причины не показываются в рабочей зоне. */
  mutedBooks: string[];
  /** Главы, для которых причины не показываются. */
  mutedChapters: string[];
}

/**
 * Потолок списков: предпочтение не должно расти бесконечно. Старые записи
 * вытесняются первыми — вернуть уведомление можно повторным тумблером.
 */
export const ISSUE_NOTIFY_LIMIT = 200;

const EMPTY: IssueNotifyPrefs = { mutedBooks: [], mutedChapters: [] };

/**
 * Снапшот для `useSyncExternalStore` обязан быть стабильным (см.
 * `utils/storage/memoryCache.ts`): React сравнивает снапшоты через `Object.is`,
 * поэтому новый объект на каждый вызов уводит подписчиков в бесконечный
 * ререндер («Maximum update depth exceeded»). Кэшируем разобранные prefs и
 * сравниваем **сырую строку** из хранилища — ссылка меняется только при
 * реальном изменении данных, а прямое `storage.setItem` в тестах продолжает
 * читаться.
 */
let cachedRaw: string | null | undefined;
let cachedPrefs: IssueNotifyPrefs = EMPTY;

type Listener = (prefs: IssueNotifyPrefs) => void;
const listeners = new Set<Listener>();

function asIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

function parsePrefs(raw: string | null): IssueNotifyPrefs {
  if (!raw) return EMPTY;
  try {
    const parsed = JSON.parse(raw) as Partial<IssueNotifyPrefs> | null;
    return {
      mutedBooks: asIdList(parsed?.mutedBooks),
      mutedChapters: asIdList(parsed?.mutedChapters),
    };
  } catch {
    return EMPTY;
  }
}

/** Текущие предпочтения. Битое значение или недоступное хранилище — пусто. */
export function getIssueNotifyPrefs(): IssueNotifyPrefs {
  const raw = getString(STORAGE_KEYS.notifyPrefs);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedPrefs = parsePrefs(raw);
  }
  return cachedPrefs;
}

function write(next: IssueNotifyPrefs): void {
  const trimmed: IssueNotifyPrefs = {
    mutedBooks: next.mutedBooks.slice(-ISSUE_NOTIFY_LIMIT),
    mutedChapters: next.mutedChapters.slice(-ISSUE_NOTIFY_LIMIT),
  };
  setString(STORAGE_KEYS.notifyPrefs, JSON.stringify(trimmed));
  // Кэш читается заново по новой сырой строке; сбрасываем на случай, если
  // запись не удалась и хранилище осталось прежним.
  cachedRaw = undefined;
  const snapshot = getIssueNotifyPrefs();
  for (const listener of [...listeners]) listener(snapshot);
}

/** Подписка на изменения предпочтений (одна на всё приложение). */
export function subscribeIssueNotify(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isBookNotifyMuted(bookId: string | null | undefined): boolean {
  if (!bookId) return false;
  return getIssueNotifyPrefs().mutedBooks.includes(bookId);
}

export function isChapterNotifyMuted(chapterId: string | null | undefined): boolean {
  if (!chapterId) return false;
  return getIssueNotifyPrefs().mutedChapters.includes(chapterId);
}

function withId(list: string[], id: string, muted: boolean): string[] {
  const without = list.filter(item => item !== id);
  return muted ? [...without, id] : without;
}

export function setBookNotifyMuted(bookId: string, muted: boolean): void {
  if (!bookId) return;
  const prefs = getIssueNotifyPrefs();
  write({ ...prefs, mutedBooks: withId(prefs.mutedBooks, bookId, muted) });
}

export function setChapterNotifyMuted(chapterId: string, muted: boolean): void {
  if (!chapterId) return;
  const prefs = getIssueNotifyPrefs();
  write({ ...prefs, mutedChapters: withId(prefs.mutedChapters, chapterId, muted) });
}
