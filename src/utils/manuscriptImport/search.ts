/**
 * Поиск по тексту рукописи в мастере импорта.
 *
 * Зачем отдельный модуль: текст импорта — это абзацы (`MarkupParagraph`), а не
 * одна строка. Панель поиска должна знать не только «где совпадение в абзаце»,
 * но и «к какому абзацу прыгнуть»: подсветка живёт в слое разметки, а прокрутка
 * — в виртуальном списке. Обе задачи считаются здесь, компонент только рисует.
 */
import type { MarkupParagraph } from './types';
import { findMatches, matchLabel, splitByMatches, type TextMatch, type TextSegment } from '../textSearch';

interface ParagraphMatch extends TextMatch {
  /** Номер абзаца в разметке: по нему прокручивается список. */
  paragraph: number;
  /** Номер совпадения по порядку во всём тексте (0-based). */
  index: number;
}

/** Совпадения по всем абзацам, в порядке чтения. */
export function findParagraphMatches(
  paragraphs: MarkupParagraph[],
  query: string
): ParagraphMatch[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const result: ParagraphMatch[] = [];
  paragraphs.forEach((paragraph, number) => {
    for (const match of findMatches(paragraph.text, trimmed)) {
      result.push({ ...match, paragraph: number, index: result.length });
    }
  });
  return result;
}

/** Совпадения конкретного абзаца — для подсветки в его строке. */
export function paragraphMatches(
  all: ParagraphMatch[],
  paragraph: number
): ParagraphMatch[] {
  return all.filter(match => match.paragraph === paragraph);
}

/** Кусочки абзаца для подсветки; активное совпадение помечено номером. */
export function paragraphSegments(
  text: string,
  matches: ParagraphMatch[],
  activeIndex: number
): TextSegment[] {
  const local: TextMatch[] = matches.map(match => ({ start: match.start, end: match.end }));
  const segments = splitByMatches(text, local);
  // Номера совпадений в абзаце — глобальные: подсветка активного не зависит от
  // того, в каком абзаце оно окажется.
  let cursor = 0;
  return segments.map(segment => {
    if (!segment.match) return segment;
    const value = { ...segment, matchIndex: matches[cursor]?.index ?? activeIndex };
    cursor += 1;
    return value;
  });
}

/** Подпись счётчика для панели: «3 из 12» / «нет совпадений». */
export function searchLabel(matches: ParagraphMatch[], active: number): string {
  return matchLabel(active + 1, matches.length);
}

/**
 * Следующее/предыдущее совпадение по кругу. `direction` — шаг: +1 вперёд, −1
 * назад. Пустой список даёт `-1` — панель показывает «нет совпадений».
 */
export function stepMatch(matches: ParagraphMatch[], active: number, direction: 1 | -1): number {
  if (matches.length === 0) return -1;
  const next = (active + direction + matches.length) % matches.length;
  return next;
}
