import { useEffect, useMemo, useState } from 'react';
import type { Book, Chapter } from '../types/book';
import {
  buildSectionSnapshots,
  type ContextSectionId,
  type ContextSectionSnapshot,
} from '../data/contextSections';
import {
  diffContextBadges,
  nextContextSeen,
  readContextSeen,
  writeContextSeen,
  type ContextSeenMap,
} from '../utils/contextSeen';

/**
 * Счётчики изменений на значках правой области.
 *
 * Правило простое и без «непрочитанных» списков: раздел, который автор открывал,
 * запоминается снимком (`count` + отпечаток содержимого). Если единиц стало
 * больше — значок показывает прирост, если содержимое изменилось без прироста —
 * показывает «1». Открытый раздел считает себя просмотренным сразу: он виден, и
 * мигать счётчиком поверх собственного содержимого незачем.
 *
 * Первый показ — всегда базовый: у раздела без записи счётчика нет, иначе при
 * открытии старой книги все значки были бы «красными».
 *
 * Хук остаётся тонким: считает `utils/contextSeen` (`diffContextBadges`,
 * `nextContextSeen`) — чистые функции, где «нет записи» и «запись изменилась»
 * разведены явными ветками.
 */
export function useContextBadges(
  book: Book | null,
  chapter: Chapter | null,
  active: ContextSectionId | null
): {
  badges: Partial<Record<ContextSectionId, number>>;
  snapshots: Record<ContextSectionId, ContextSectionSnapshot> | null;
} {
  const [seen, setSeen] = useState<ContextSeenMap>(() => readContextSeen());

  const snapshots = useMemo(
    () => (book && chapter ? buildSectionSnapshots(book, chapter) : null),
    [book, chapter]
  );

  const bookId = book?.id ?? null;
  const chapterId = chapter?.id ?? null;

  useEffect(() => {
    if (!bookId || !chapterId || !snapshots) return;
    const next = nextContextSeen(readContextSeen(), snapshots, bookId, chapterId, active);
    if (!next) return;
    writeContextSeen(bookId, next);
    setSeen(next);
  }, [active, bookId, chapterId, snapshots]);

  const badges = useMemo(
    () =>
      bookId && chapterId && snapshots
        ? diffContextBadges(seen, snapshots, bookId, chapterId)
        : {},
    [bookId, chapterId, seen, snapshots]
  );

  return { badges, snapshots };
}
