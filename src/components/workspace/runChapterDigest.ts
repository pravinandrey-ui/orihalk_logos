/**
 * Итог главы прогона: что получилось, а не вопрос «дальше?».
 *
 * Собирается из уже существующих фактов — замечаний сессии (`chapterInsights`),
 * счётчиков ревизии (`lastPatches`) и диффа Библии по главе. Карточка паузы
 * только рисует: чисел она не придумывает, второго источника правды нет.
 */
import type { Book, Chapter } from '../../types/book';
import type { ExtractedEntityDiff } from '../../types/agent';
import type { RevisionDiff } from '../../utils/revisionDiff';
import type { ChapterInsights } from '../../stores/useRunStore';
import { tryParseCritique } from '../../utils/revisionBrief';
import { isPlotLineClosedStatus } from '../../types/entities';
import { parseNumberedPoints } from '../../types/revision';
import { parseBetaRemarks } from '../../utils/betaFeedback';

interface ChapterRevisionDigest {
  total: number;
  applied: number;
  failed: number;
  /**
   * Глава переписана целиком: якоря правок не нашлись (`RevisionDiff.aborted`).
   * Показывать «правок: 7» в этом случае — врать: применено ноль.
   */
  fullRewrite: boolean;
}

interface RunChapterDigest {
  chapterNumber: number;
  words: number;
  revision: ChapterRevisionDigest | null;
  /** Средняя оценка Критика (темп, диалоги, эмоции), одна цифра после запятой. */
  criticScore: number | null;
  /** Сколько замечаний собрали бета-читатель и проверка непрерывности. */
  notes: number;
  linesClosed: number;
  linesOpened: number;
}

/** Слова главы: сохранённый счётчик, иначе считаем по тексту. */
function wordsOf(chapter: Chapter | null | undefined): number {
  if (!chapter) return 0;
  if (typeof chapter.wordCount === 'number' && chapter.wordCount > 0) return chapter.wordCount;
  const text = chapter.content?.trim();
  return text ? text.split(/\s+/).length : 0;
}

function revisionOf(
  chapterNumber: number,
  patches: RevisionDiff | null
): ChapterRevisionDigest | null {
  if (!patches || patches.chapterNumber !== chapterNumber || patches.total === 0) return null;
  return {
    total: patches.total,
    applied: patches.applied,
    failed: patches.failed,
    // Отказ целиком при непустых правках = переписано без якорей.
    fullRewrite: patches.aborted,
  };
}

/** Замечания беты и непрерывности считаются пунктами, как в панели «Замечания». */
function notesOf(insights: ChapterInsights | null): number {
  if (!insights) return 0;
  let notes = 0;
  for (const result of insights.results) {
    if (result.agentId === 'betaReader') {
      // Только замечания: «что работает» — не пункт правки и не «замечание».
      notes += parseBetaRemarks(result.text).length;
    }
    if (result.agentId === 'continuityChecker') {
      notes += parseNumberedPoints(result.text).length;
    }
  }
  return notes;
}

function criticScoreOf(insights: ChapterInsights | null): number | null {
  const text =
    [...(insights?.results ?? [])].reverse().find(result => result.agentId === 'critic')?.text ?? '';
  const critique = tryParseCritique(text);
  if (!critique) return null;
  const scores = [
    critique.pacingScore,
    critique.dialogueScore,
    critique.emotionalImpactScore,
  ].filter(value => typeof value === 'number');
  if (scores.length === 0) return null;
  const average = scores.reduce((sum, value) => sum + value, 0) / scores.length;
  return Math.round(average * 10) / 10;
}

/** Строки «закрыто линий: 1 · открыто: 2» — по диффу именно этой главы. */
function linesOf(diff: ExtractedEntityDiff | null): { closed: number; opened: number } {
  if (!diff) return { closed: 0, opened: 0 };
  return {
    closed: diff.plotLinesToUpdate.filter(update => isPlotLineClosedStatus(update.status)).length,
    opened: diff.plotLinesToCreate.filter(line => !isPlotLineClosedStatus(line.status)).length,
  };
}

export function buildRunChapterDigest(params: {
  chapterNumber: number;
  book: Book | null;
  insights: ChapterInsights | null;
  lastPatches: RevisionDiff | null;
  /** Дифф Библии этой главы; `null` — «Мир» в прогоне не выполнялся. */
  entityDiff: ExtractedEntityDiff | null;
}): RunChapterDigest {
  const { chapterNumber, book, insights, lastPatches, entityDiff } = params;
  const chapter = book?.chapters.find(item => item.number === chapterNumber) ?? null;
  const lines = linesOf(entityDiff);
  return {
    chapterNumber,
    words: wordsOf(chapter),
    revision: revisionOf(chapterNumber, lastPatches),
    criticScore: criticScoreOf(insights),
    notes: notesOf(insights),
    linesClosed: lines.closed,
    linesOpened: lines.opened,
  };
}

/** Подпись ревизии: «ревизия: 7 правок, 6 применено, 1 не найдено». */
export function describeRevisionDigest(revision: ChapterRevisionDigest): string {
  if (revision.fullRewrite) {
    return 'глава переписана целиком (якоря не найдены)';
  }
  const parts = [`${revision.total} правок`];
  parts.push(`применено ${revision.applied}`);
  if (revision.failed > 0) parts.push(`не найдено ${revision.failed}`);
  return `ревизия: ${parts.join(', ')}`;
}
