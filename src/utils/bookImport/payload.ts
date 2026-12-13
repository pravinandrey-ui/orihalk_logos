/**
 * Сборка нагрузки записи из результатов анализа.
 *
 * Между «пачки разобраны» и «книга записана» есть ровно один шаг преобразования,
 * и он должен быть один: иначе предпросмотр, оценка объёма и сама запись начнут
 * считать разное. Функции чистые — их покрывает unit-тест.
 */
import type {
  ImportAnalysisMode,
  ImportChannel,
  ImportChapterSummary,
  ImportEntityDiff,
  ImportIssue,
  ImportIssueDecision,
  ImportSource,
  ImportWindowResult,
  ImportedBookChapter,
  ImportedBookMeta,
  ImportedBookPayload,
} from '../../types/bookImport';
import type { ParsedChapter, ParsedManuscript } from '../manuscriptImport/types';
import {
  buildImportedGenerationConfig,
  buildImportedStyleConfig,
  type StyleHints,
} from './styleHints';
import { suggestedPromptSetId } from '../../data/workTypes';
import { deliveredIssues, uniqueIssues } from './issueDecisions';

/**
 * Диффы по номерам глав. Провенанс берёт **последнюю** главу пачки: сущности,
 * известные из пачки 1–10, известны «по главу 10», как и у Хранителя мира.
 */
export function diffsFromResults(results: ImportWindowResult[]): ImportEntityDiff[] {
  return results
    .filter(result => !result.skipped && result.chapterNumbers.length > 0)
    .map(result => ({
      chapterNumber: Math.max(...result.chapterNumbers),
      diff: result.diff,
    }))
    .sort((a, b) => a.chapterNumber - b.chapterNumber);
}

/** Саммари всех разобранных глав, по номеру главы. */
export function collectSummaries(results: ImportWindowResult[]): ImportChapterSummary[] {
  const byNumber = new Map<number, string>();
  for (const result of results) {
    if (result.skipped) continue;
    for (const item of result.summaries) {
      const summary = item.summary.trim();
      if (summary) byNumber.set(item.number, summary);
    }
  }
  return [...byNumber.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([number, summary]) => ({ number, summary }));
}

/** Все замечания по книге: сводка шага «Результат» и провенанс импорта. */
export function collectImportIssues(results: ImportWindowResult[]): ImportIssue[] {
  return results
    .filter(result => !result.skipped)
    .flatMap(result => result.issues ?? [])
    .sort((a, b) => a.chapterNumber - b.chapterNumber);
}

/** Сколько глав реально прошло через анализ (для провенанса). */
function countAnalyzedChapters(results: ImportWindowResult[]): number {
  return results
    .filter(result => !result.skipped)
    .reduce((sum, result) => sum + result.chapterNumbers.length, 0);
}

/**
 * Главы к записи: саммари из анализа подставляется в `Chapter.summary`.
 *
 * Главы без текста в книгу не едут: анализ получает только непустые, и книга не
 * должна содержать «пустых глав» с одним названием.
 */
function chaptersWithSummaries(
  chapters: ParsedChapter[],
  summaries: ImportChapterSummary[]
): ImportedBookChapter[] {
  const byNumber = new Map(summaries.map(item => [item.number, item.summary]));
  return chapters
    .map((chapter, index) => ({
      title: chapter.title,
      text: chapter.text,
      summary: byNumber.get(index + 1),
    }))
    .filter(chapter => chapter.text.trim().length > 0);
}

interface BuildPayloadInput {
  meta: ImportedBookMeta;
  chapters: ParsedChapter[];
  results: ImportWindowResult[];
  manuscript: ParsedManuscript;
  mode: ImportAnalysisMode;
  channel: ImportChannel;
  /** Провайдер и модель, если анализ шёл через API. */
  model?: string;
  /** Наблюдения стиля из шага «Стиль» (без него книга пишется как раньше). */
  styleHints?: StyleHints | null;
  /**
   * Решения по замечаниям: игнорированные в нагрузку не попадают. Провенанс
   * считает **доставленные** — `issuesCount` не врёт о том, что уехало в книгу.
   */
  issueDecisions?: Record<string, ImportIssueDecision>;
}

/** Единственная нагрузка записи книги. */
export function buildImportPayload(input: BuildPayloadInput): ImportedBookPayload {
  const skippedAll = input.results.every(result => result.skipped);
  const hints = input.styleHints ?? null;
  const chapters = chaptersWithSummaries(input.chapters, collectSummaries(input.results));
  const issues = uniqueIssues(
    deliveredIssues(collectImportIssues(input.results), input.issueDecisions)
  );
  const issuesCount = issues.length;
  const importSource: ImportSource = {
    format: input.manuscript.format,
    fileName: input.manuscript.fileName,
    bytes: input.manuscript.bytes,
    importedAt: Date.now(),
    mode: input.mode,
    channel: input.channel,
    chaptersAnalyzed: skippedAll ? 0 : countAnalyzedChapters(input.results),
    chapterCount: input.chapters.length,
    ...(input.model ? { model: input.model } : {}),
    ...(hints ? { styleSource: hints.useStyle ? ('heuristic' as const) : ('none' as const) } : {}),
    ...(issuesCount > 0 ? { issuesCount } : {}),
  };

  const styleConfig = buildImportedStyleConfig(hints, input.meta.genre);
  const generationConfig = buildImportedGenerationConfig(hints, chapters.length);
  // Набор промптов: подсказка шага «Стиль» либо тот же резолвер по жанру книги.
  const promptSetId =
    hints?.promptSetId ??
    suggestedPromptSetId({ genre: input.meta.genre, kind: input.meta.kind });

  return {
    meta: input.meta,
    chapters,
    diffs: diffsFromResults(input.results),
    // Замечания едут в нагрузку: без них отчёт аналитика умирал на шаге
    // «Готово», хотя счётчик `issuesCount` уже врал о том, что он в книге.
    ...(issues.length > 0 ? { issues } : {}),
    importSource,
    ...(styleConfig ? { styleConfig } : {}),
    ...(generationConfig ? { generationConfig } : {}),
    ...(promptSetId ? { promptSetId } : {}),
  };
}

/** Подпись канала для бейджа «Из файла · FB2 · без ИИ». */
export function importSourceLabel(source: ImportSource): string {
  const format = source.format.toUpperCase();
  const channel =
    source.channel === 'api' ? 'API' : source.channel === 'external' ? 'внешний чат' : 'без ИИ';
  const mode = source.mode === 'fast' ? 'быстрый разбор' : 'полный разбор';
  return `Из файла · ${format} · ${channel}, ${mode}`;
}

/** Подпись источника манеры: провенанс в шаге «Готово». */
export function styleSourceLabel(source: ImportSource): string {
  if (source.styleSource === 'model') return 'манера уточнена моделью';
  if (source.styleSource === 'heuristic') return 'манера — по тексту, без ИИ';
  return 'манера не задавалась';
}
