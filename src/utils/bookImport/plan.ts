/**
 * Планировщик анализа импортированной книги: главы → пачки запросов.
 *
 * Режимы не «хуже/лучше», а разные:
 *  - `full` — полный текст глав пачками, каждая глава анализируется целиком;
 *  - `fast`  — главы с усечением (начало + финал), но **все** главы попадают в
 *    анализ, поэтому саммари и Библия покрывают книгу целиком.
 *
 * Число пачек ограничено (`BOOK_IMPORT_LIMITS`), поэтому бюджет пачки растёт
 * вместе с объёмом книги: лимит — это число запросов, а не размер текста.
 */
import type { ImportAnalysisMode, ImportWindow } from '../../types/bookImport';
import type { ParsedChapter } from '../manuscriptImport/types';
import { BOOK_IMPORT_LIMITS } from './limits';

/** Оценка прогона до запуска: сколько запросов и сколько знаков текста. */
export interface ImportPlan {
  windows: ImportWindow[];
  /** Знаки текста во всех пачках (без системного промпта и шапки). */
  promptChars: number;
  /** Запросов всего: пачки + один запрос метаданных. */
  requests: number;
}

/** Усечение главы в быстром режиме: начало и финал, середина опускается. */
function truncateChapter(text: string): string {
  const limit = BOOK_IMPORT_LIMITS.fastChapterHeadChars + BOOK_IMPORT_LIMITS.fastChapterTailChars;
  const trimmed = text.trim();
  if (trimmed.length <= limit) return trimmed;
  const head = trimmed.slice(0, BOOK_IMPORT_LIMITS.fastChapterHeadChars).trimEnd();
  const tail = trimmed.slice(trimmed.length - BOOK_IMPORT_LIMITS.fastChapterTailChars).trimStart();
  return `${head}\n[…]\n${tail}`;
}

/** Текст главы, который реально уйдёт в модель в выбранном режиме. */
export function chapterTextForMode(text: string, mode: ImportAnalysisMode): string {
  return mode === 'fast' ? truncateChapter(text) : text.trim();
}

/** Бюджет знаков одной пачки: ограничение по числу пачек важнее размера. */
function windowBudget(totalChars: number, maxWindows: number): number {
  return Math.max(BOOK_IMPORT_LIMITS.fullWindowChars, Math.ceil(totalChars / Math.max(1, maxWindows)));
}

/**
 * Раскладывает главы по пачкам. Главы не дробятся между пачками: саммари
 * относится к главе целиком, поэтому пачка — это целые главы.
 */
export function planImportWindows(
  chapters: ParsedChapter[],
  mode: ImportAnalysisMode
): ImportPlan {
  const maxWindows =
    mode === 'fast' ? BOOK_IMPORT_LIMITS.fastMaxWindows : BOOK_IMPORT_LIMITS.maxWindows;
  const texts = chapters.map(chapter => chapterTextForMode(chapter.text, mode));
  const totalChars = texts.reduce((sum, text) => sum + text.length, 0);
  const budget = windowBudget(totalChars, maxWindows);

  let windows: ImportWindow[] = [];
  let current: { numbers: number[]; chars: number } = { numbers: [], chars: 0 };
  const flush = () => {
    if (current.numbers.length === 0) return;
    windows.push({ index: windows.length, chapterNumbers: current.numbers, chars: current.chars });
    current = { numbers: [], chars: 0 };
  };

  chapters.forEach((_chapter, index) => {
    const chars = texts[index].length;
    if (current.numbers.length > 0 && current.chars + chars > budget) flush();
    current.numbers.push(index + 1);
    current.chars += chars;
  });
  flush();

  // Быстрый режим ограничен числом запросов жёстко: хвостовые пачки
  // присоединяются к последней допустимой, иначе «быстрый» теряет смысл.
  if (windows.length > maxWindows) {
    const head = windows.slice(0, maxWindows - 1);
    const tail = windows.slice(maxWindows - 1);
    const merged: ImportWindow = {
      index: head.length,
      chapterNumbers: tail.flatMap(window => window.chapterNumbers),
      chars: tail.reduce((sum, window) => sum + window.chars, 0),
    };
    windows = [...head, merged];
  }

  const promptChars = windows.reduce((sum, window) => sum + window.chars, 0);
  return { windows, promptChars, requests: windows.length + 1 };
}
