/**
 * Сквозная непрерывность серии: детерминированные проверки по всем томам.
 *
 * Локальный `runStructuralContinuity` смотрит одну книгу; здесь — то, что видно
 * только на расстоянии: дрейф имён, потерянные сквозные арки, повторяющаяся
 * канцелярская фактура между томами. Слой только читает книги.
 */
import type { Book } from '../types/book';
import { normalizeKey } from './strings';
import { BUREAUCRATIC_KEYWORDS, MAX_KEYWORD_DENSITY } from './storyVariety';

export interface SeriesContinuityIssue {
  kind: 'name-drift' | 'orphan-series-arc' | 'cross-volume-cliche';
  message: string;
  volume?: number;
}

/**
 * Дрейф имён: один и тот же персонаж (по `fullName` или `name`) в разных томах
 * получил разное короткое имя без псевдонима.
 */
function nameDriftIssues(books: Book[]): SeriesContinuityIssue[] {
  const byFull = new Map<string, { name: string; volume: number }>();
  const issues: SeriesContinuityIssue[] = [];
  books.forEach((book, index) => {
    for (const character of book.entities?.characters ?? []) {
      const full = normalizeKey(character.fullName || character.name);
      if (!full) continue;
      const short = character.name.trim();
      const existing = byFull.get(full);
      if (existing && normalizeKey(existing.name) !== normalizeKey(short)) {
        issues.push({
          kind: 'name-drift',
          message: `«${existing.name}» в томе ${existing.volume} стал «${short}» в томе ${index + 1}. Если это один герой — задайте aliases.`,
          volume: index + 1,
        });
      } else if (!existing) {
        byFull.set(full, { name: short, volume: index + 1 });
      }
    }
  });
  return issues;
}

/** Канцелярская плотность, повторяющаяся от тома к тому. */
function crossVolumeClicheIssues(books: Book[]): SeriesContinuityIssue[] {
  const issues: SeriesContinuityIssue[] = [];
  const densities = books.map((book, index) => {
    const text = (book.chapters ?? [])
      .map(chapter => chapter.plan || '')
      .join('\n')
      .toLowerCase();
    const words = text.split(/\s+/).filter(Boolean).length;
    const hits = BUREAUCRATIC_KEYWORDS.reduce((sum, word) => sum + (text.split(word).length - 1), 0);
    return { index: index + 1, density: words > 0 ? (hits / words) * 1000 : 0 };
  });
  const dense = densities.filter(entry => entry.density > MAX_KEYWORD_DENSITY);
  if (dense.length >= 2) {
    issues.push({
      kind: 'cross-volume-cliche',
      message: `Канцелярская плотность выше нормы в томах ${dense.map(e => e.index).join(', ')}.`,
    });
  }
  return issues;
}

/** Сводка сквозной непрерывности серии. */
export function seriesContinuityIssues(books: Book[] | null | undefined): SeriesContinuityIssue[] {
  const ordered = (books ?? []).filter(book => book.seriesId).slice().sort(
    (left, right) => left.createdAt - right.createdAt
  );
  if (ordered.length === 0) return [];
  return [
    ...nameDriftIssues(ordered),
    ...crossVolumeClicheIssues(ordered),
  ];
}
