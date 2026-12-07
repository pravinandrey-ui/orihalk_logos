import { STORAGE_KEYS } from './storageKeys';
import { getString, setString } from './localStore';
import {
  CONTEXT_SECTION_IDS,
  type ContextSectionId,
  type ContextSectionSnapshot,
} from '../data/contextSections';

/**
 * «Что автор уже видел» в разделах правой области — одно JSON-хранилище
 * `{ 'книга|глава|раздел': { count, fingerprint } }`.
 *
 * Зачем это отдельно от книги: счётчик изменений — **подсказка внимания**, а не
 * свойство произведения. Он не должен ни попадать в бэкап, ни менять текст. Ключ
 * живёт на устройстве (`NEVER_BACKUP`).
 *
 * Записи чистятся по книге при каждой записи: подсказка нужна для открытой книги,
 * а при возврате к другой книге счётчики просто начинаются заново — значок не
 * мигает «сотней изменений» там, где автор просто давно не был.
 */
interface ContextSeenEntry {
  count: number;
  fingerprint: string;
}

export type ContextSeenMap = Record<string, ContextSeenEntry>;

/** Ключ записи: раздел принадлежит паре «книга + глава». */
export function contextSeenKey(
  bookId: string,
  chapterId: string,
  sectionId: ContextSectionId
): string {
  return `${bookId}|${chapterId}|${sectionId}`;
}

/** Записи разделов, которые автор уже видел. Битое значение — пустая карта. */
export function readContextSeen(): ContextSeenMap {
  const raw = getString(STORAGE_KEYS.contextSeen);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const seen: ContextSeenMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const entry = value as Partial<ContextSeenEntry>;
      if (typeof entry.count !== 'number' || typeof entry.fingerprint !== 'string') continue;
      seen[key] = { count: entry.count, fingerprint: entry.fingerprint };
    }
    return seen;
  } catch {
    return {};
  }
}

/**
 * Записать снимки, оставив в хранилище только открытую книгу: счётчик — подсказка
 * текущей работы, а не журнал по всем книгам.
 */
export function writeContextSeen(bookId: string, seen: ContextSeenMap): void {
  const prefix = `${bookId}|`;
  const next: ContextSeenMap = {};
  for (const [key, entry] of Object.entries(seen)) {
    if (key.startsWith(prefix)) next[key] = entry;
  }
  setString(STORAGE_KEYS.contextSeen, JSON.stringify(next));
}

/**
 * Прирост содержимого по разделам: число на значке.
 *
 * Раздел без записи счётчика не носит — первый показ это базовый замер, а не
 * «изменение». Прирост `count` показывается числом, правка без прироста
 * (переписали план, сменили фокал) — единицей.
 *
 * Чистая функция: счётчики считаются из снимка и карты «уже видел», поэтому
 * проверяются unit-тестом, а не браузером.
 */
export function diffContextBadges(
  seen: ContextSeenMap,
  snapshots: Record<ContextSectionId, ContextSectionSnapshot>,
  bookId: string,
  chapterId: string
): Partial<Record<ContextSectionId, number>> {
  const badges: Partial<Record<ContextSectionId, number>> = {};
  for (const id of CONTEXT_SECTION_IDS) {
    const previous = seen[contextSeenKey(bookId, chapterId, id)];
    if (!previous) continue;
    const snapshot = snapshots[id];
    const growth = snapshot.count - previous.count;
    if (growth > 0) badges[id] = growth;
    else if (snapshot.fingerprint !== previous.fingerprint) badges[id] = 1;
  }
  return badges;
}

/**
 * Следующая карта «уже видел» — или `null`, если менять нечего.
 *
 * Ветки явные, потому что это и было причиной падения: «нет записи» и
 * «открытый раздел изменился» — разные поводы записать снимок, и проверка
 * `previous.count` до проверки на отсутствие `previous` бросала `TypeError` на
 * первом открытии любого раздела.
 */
export function nextContextSeen(
  seen: ContextSeenMap,
  snapshots: Record<ContextSectionId, ContextSectionSnapshot>,
  bookId: string,
  chapterId: string,
  active: ContextSectionId | null
): ContextSeenMap | null {
  const next: ContextSeenMap = { ...seen };
  let changed = false;

  for (const id of CONTEXT_SECTION_IDS) {
    const snapshot = snapshots[id];
    const key = contextSeenKey(bookId, chapterId, id);
    const previous = next[key];

    // Записи нет — это базовый замер: значок молчит, снимок запоминается.
    if (!previous) {
      next[key] = { count: snapshot.count, fingerprint: snapshot.fingerprint };
      changed = true;
      continue;
    }

    // Открытый раздел считает себя просмотренным сразу: он на экране, и счётчик
    // поверх собственного содержимого не нужен.
    if (active !== id) continue;
    const isSame =
      previous.count === snapshot.count && previous.fingerprint === snapshot.fingerprint;
    if (isSame) continue;
    next[key] = { count: snapshot.count, fingerprint: snapshot.fingerprint };
    changed = true;
  }

  return changed ? next : null;
}
