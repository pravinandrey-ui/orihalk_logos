import { Book } from '../../types/book';
import { PlotLine } from '../../types/entities';
import { FinaleRisk } from '../../types/finale';
import { emptyEntities, makeBook as makeBaseBook, makeChapter } from '../../test/factories';

/** Сюжетная линия: в тестах важны только имя, статус и важность. */
export function plotLine(
  name: string,
  status: PlotLine['status'],
  importance = 'main',
  extra?: Record<string, unknown>
): PlotLine {
  return {
    id: `plot-${name}`,
    name,
    description: `${name} — описание.`,
    status,
    arc: '',
    importance,
    canonFacts: [],
    details: [],
    ...extra,
  } as unknown as PlotLine;
}

/**
 * Книга с заданными линиями, главами и целевым объёмом.
 * `writtenChapters` — сколько первых глав уже имеют текст.
 */
export function makeBook(options: {
  lines?: PlotLine[];
  chapterCount?: number;
  writtenChapters?: number;
  targetChapterCount?: number;
  finaleConfig?: Book['finaleConfig'];
  withoutConfig?: boolean;
}): Book {
  const chapterCount = options.chapterCount ?? 0;
  const written = options.writtenChapters ?? 0;
  const book = makeBaseBook({
    chapters: Array.from({ length: chapterCount }, (_, i) =>
      makeChapter({
        number: i + 1,
        title: `Глава ${i + 1}`,
        plan: '',
        content: i < written ? `Текст главы ${i + 1}` : '',
      })
    ),
    entities: { ...emptyEntities(), plotLines: options.lines ?? [] },
    generationConfig: {
      steps: ['plan', 'text', 'world'],
      targetChapterCount: options.targetChapterCount ?? (chapterCount || 20),
      pauseBetweenChapters: false,
    },
    finaleConfig: options.finaleConfig,
  });
  if (options.withoutConfig) delete book.generationConfig;
  return book;
}

/** Риск аудита с дефолтными полями. */
export function risk(overrides: Partial<FinaleRisk>): FinaleRisk {
  return {
    severity: 'warning',
    issue: 'Проблема',
    explanation: '',
    suggestion: '',
    ...overrides,
  };
}
