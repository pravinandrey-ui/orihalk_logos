import { Book, Chapter } from '../types/book';
import { hasWorldStage } from '../utils/pipelineResolve';

interface BibleFreshness {
  /** true, если после последнего обновления Библии появлялся текст в главах. */
  isStale: boolean;
  /** Главы, текст которых новее, чем Библия. */
  staleChapters: Chapter[];
  /** Метка последнего обновления Библии. */
  bibleUpdatedAt: number;
}

/**
 * Чистый расчёт свежести Библии. Глава считается устаревшей, если её текст
 * обновлялся позже последнего обновления Библии (проверка по времени) **или**
 * если её номер выше маркера `bibleActualizedThroughChapter` (проверка по
 * провенансу). Второй критерий включается только когда маркер задан — у старых
 * книг он отсутствует, и они опираются на метки времени.
 */
export function computeBibleFreshness(book: Book | null | undefined): BibleFreshness {
  if (!book) return { isStale: false, staleChapters: [], bibleUpdatedAt: 0 };
  const bibleUpdatedAt = book.bibleUpdatedAt ?? book.createdAt ?? 0;
  const actualizedThrough = book.bibleActualizedThroughChapter;
  const actualizedIds = book.bibleActualizedChapterIds
    ? new Set(book.bibleActualizedChapterIds)
    : null;
  const staleChapters = book.chapters.filter(ch => {
    if (!ch.content || !ch.content.trim()) return false;
    const updated = ch.contentUpdatedAt ?? 0;
    if (updated > bibleUpdatedAt) return true;
    // Список id — точный провенанс: глава, переставленная вниз, не становится
    // «учтённой» только из-за номера. У старых книг списка нет — номерной маркер.
    if (actualizedIds) return !actualizedIds.has(ch.id);
    if (actualizedThrough !== undefined && ch.number > actualizedThrough) return true;
    return false;
  });
  return { isStale: staleChapters.length > 0, staleChapters, bibleUpdatedAt };
}

/**
 * Нужно ли спрашивать автора про устаревшую Библию.
 *
 * Правило: **если в пайплайне есть этап «Мир», модалка свежести не открывается** —
 * Хранитель и так предусмотрен пайплайном. Главу можно писать по чуть отставшей
 * Библии: это осознанный размен — «Мир» закрывает разрыв после текста, а
 * непрерывный прогон актуализирует Библию перед каждой следующей главой. При
 * этом полоса прогона уже показывает чипс «Библия отстаёт от текста», так что
 * разрыв не теряется.
 *
 * Чистая функция без React: по ней идут и pre-flight, и проверка после записи
 * текста — правило не может разойтись между входами.
 */
export function shouldAskBibleFreshness(book: Book | null | undefined): boolean {
  if (!computeBibleFreshness(book).isStale) return false;
  return !hasWorldStage(book);
}

/**
 * Глава уже учтена в Библии — провенанс, а не наличие изменений.
 *
 * Пустой дифф Хранителя мира — валидный успешный ответ («изменений нет»), поэтому
 * `entitiesChanged` не может служить признаком пройденного шага. Критерий:
 * текст не новее последнего обновления Библии **и** номер главы не выше маркера
 * `bibleActualizedThroughChapter` (у старых книг маркера нет — опираемся на время).
 */
// `includes` на каждой строке дерева давал O(глав²) на рендер. Массив заменяется
// при изменении, поэтому Set можно кэшировать по ссылке без инвалидации.
const actualizedSetCache = new WeakMap<readonly string[], Set<string>>();
function actualizedSet(ids: readonly string[]): Set<string> {
  let set = actualizedSetCache.get(ids);
  if (!set) {
    set = new Set(ids);
    actualizedSetCache.set(ids, set);
  }
  return set;
}

export function isChapterActualized(
  book: Book | null | undefined,
  chapter: Chapter | null | undefined
): boolean {
  if (!book || !chapter) return false;
  if (!chapter.content || !chapter.content.trim()) return false;
  const bibleUpdatedAt = book.bibleUpdatedAt ?? book.createdAt ?? 0;
  if ((chapter.contentUpdatedAt ?? 0) > bibleUpdatedAt) return false;
  const actualizedIds = book.bibleActualizedChapterIds;
  if (actualizedIds) return actualizedSet(actualizedIds).has(chapter.id);
  const actualizedThrough = book.bibleActualizedThroughChapter;
  if (actualizedThrough !== undefined && chapter.number > actualizedThrough) return false;
  return true;
}
