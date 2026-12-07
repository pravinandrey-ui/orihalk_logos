/**
 * Что именно изменила ревизия и где.
 *
 * Раньше ревизия отвечала «оценить?» и счётчиком правок в журнале: автор не
 * видел, что и где изменилось. Здесь считается факт — применено, не найдено,
 * отказ целиком — и **диапазоны** изменённых фрагментов в итоговом тексте, чтобы
 * `RunTextPane` мог их подсветить, не трогая редактор (курсор и undo не должны
 * дёргаться от чтения).
 *
 * Поиск якорей не дублируется: он живёт в `utils/patchApplier.ts`
 * (`locateRevisionPatches`), здесь — только перенос границ в координаты
 * результата.
 */
import { locateRevisionPatches, type RevisionPatch } from './patchApplier';

/** Диапазон в итоговом тексте: `[start, end)`. */
interface RevisionDiffRange {
  start: number;
  end: number;
}

/** Результат ревизии, пригодный для показа: факт, диапазоны и итоговый текст. */
export interface RevisionDiff {
  chapterNumber: number;
  /** Итоговый текст: подсветка показывается, только если книга содержит его же. */
  text: string;
  /** Сколько правок предложила модель. */
  total: number;
  /** Сколько применилось. */
  applied: number;
  /** Сколько якорей не нашлось (при отказе — все). */
  failed: number;
  /** Отказ целиком: текст не изменён ни на символ. */
  aborted: boolean;
  /** Диапазоны замен в координатах `text`. */
  ranges: RevisionDiffRange[];
  /** Причины промахов — одной строкой для панели правок. */
  reasons: string[];
}

/**
 * Статистика правок и диапазоны для подсветки.
 *
 * Правило `patchApplier` сохранено: при хотя бы одном промахе текст не меняется
 * вообще, поэтому диапазонов нет и `aborted` = true. Это не ошибка — автор видит
 * «не найдено 1», а глава остаётся целой.
 */
export function buildRevisionDiff(
  chapterNumber: number,
  source: string,
  patches: RevisionPatch[]
): RevisionDiff {
  const { located, failed } = locateRevisionPatches(source, patches);
  const reasons = failed.map(item => item.reason);

  if (failed.length > 0) {
    return {
      chapterNumber,
      text: source,
      total: patches.length,
      applied: 0,
      failed: failed.length,
      aborted: true,
      ranges: [],
      reasons,
    };
  }

  // Слева направо: границы считаются по растущему результату, поэтому сдвиг
  // индексов после каждой вставки учитывается сам.
  const ordered = [...located].sort((a, b) => a.start - b.start);
  let text = '';
  let cursor = 0;
  const ranges: RevisionDiffRange[] = [];
  for (const item of ordered) {
    text += source.slice(cursor, item.start);
    const start = text.length;
    text += item.patch.replace;
    ranges.push({ start, end: text.length });
    cursor = item.end;
  }
  text += source.slice(cursor);

  return {
    chapterNumber,
    text,
    total: patches.length,
    applied: ordered.length,
    failed: 0,
    aborted: false,
    ranges,
    reasons: [],
  };
}

/** Кусок текста и признак «здесь правка» — вход для подсветки без dangerouslySetInnerHTML. */
interface RevisionDiffSegment {
  text: string;
  changed: boolean;
}

/**
 * Разбить текст по диапазонам правок.
 *
 * Возвращает массив кусков: подсветка рисуется React-элементами, а не HTML —
 * текст главы остаётся текстом, экранирование не нужно.
 */
export function segmentText(text: string, ranges: RevisionDiffRange[]): RevisionDiffSegment[] {
  if (ranges.length === 0) return text ? [{ text, changed: false }] : [];

  const sorted = [...ranges]
    .filter(range => range.end > range.start && range.start < text.length)
    .sort((a, b) => a.start - b.start);

  const segments: RevisionDiffSegment[] = [];
  let cursor = 0;
  for (const range of sorted) {
    const start = Math.max(cursor, range.start);
    if (start > cursor) segments.push({ text: text.slice(cursor, start), changed: false });
    const end = Math.min(text.length, Math.max(start, range.end));
    if (end > start) segments.push({ text: text.slice(start, end), changed: true });
    cursor = end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), changed: false });
  return segments;
}
