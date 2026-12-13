/**
 * Данные раздела «Аналитика» — одно чтение книги на рендер.
 *
 * Кэш метрик: `useMemo` по самой книге (она обновляется новым объектом при любой
 * записи) и по строке счётчиков слов глав; внутри — `analyzeProseCached` и
 * кэшированный `chapterVolume` (WeakMap по объекту главы), поэтому сохранение
 * одной главы не пересчитывает метрики и объём остальных.
 *
 * Ничего не пишет и не вызывает API: слой чтения.
 */

import { useMemo } from 'react';
import type { Book } from '../../types/book';
import type { ChapterAnalysis } from '../../types/analysis';
import type {
  RevisionChoice,
  RevisionRemarkAgent,
  RevisionRemarkBreakdown,
} from '../../types/revision';
import { mergeRemarkBreakdown } from '../../utils/revisionUsefulness';
import {
  buildBookProseQualityReport,
  proseThresholdsForLevel,
  type BookProseQualityReport,
} from '../../utils/proseQuality';
import { resolveHumanizationLevel } from '../../utils/humanizationLevel';
import type { QualityVerdict } from '../../utils/quality';
import { qualityDeltaFromIndex } from '../../utils/quality';
import { chapterVolume } from '../../utils/volumeCounters';
import { resolveChapterWordRange, DEFAULT_CHAPTER_WORD_RANGE } from '../../utils/chapterVolume';
import { countCompletedChapters } from '../../utils/chapterProgress';
import {
  buildBookScorecard,
  buildLimitations,
  overallVerdict,
  verdictLine,
  longestEqualRun,
  median,
  type BookScorecard,
  type OverallVerdict,
} from '../../utils/bookScorecard';
import {
  collectBookIssues,
  type BookDiagnosticsExtra,
} from '../../utils/bookDiagnostics';
import {
  actionableIssues,
  filterIgnoredIssues,
  groupIssues,
  systemicCount,
  type BookIssue,
  type IssueGroup,
} from '../../utils/bookIssue';
import {
  analyzeProseCached,
  compareTempo,
  classifyChapterVolume,
  type ProseMetrics,
  type RangeStatus,
  type TempoRow,
} from '../../utils/textMetrics';

export interface QualityPoint {
  id: string;
  number: number;
  title: string;
  composite: number;
  previous?: number;
}

export interface RemarkUsefulness {
  agentId: RevisionRemarkAgent;
  offered: number;
  accepted: number;
}

export interface QualitySummary {
  points: QualityPoint[];
  average: number;
  trend: QualityVerdict | null;
  below: QualityPoint[];
  revisionPairs: Array<{ id: string; number: number; before: number; after: number; verdict: string }>;
  /** Доля замечаний, принятых автором, по агентам. */
  remarkUsefulness: RemarkUsefulness[];
  /** Итог A/B/C: что автор выбирал после ревизии (данные для эксперимента). */
  choiceCounts: { original: number; revision: number; selected: number; undecided: number };
  /** Средняя дельта оценки по выбору A/B/C — данные эксперимента, а не вера. */
  revisionExperiment: Array<{
    choice: RevisionChoice | 'undecided';
    count: number;
    avgDelta: number | null;
  }>;
}

export interface HeatCell {
  id: string;
  number: number;
  title: string;
  words: number;
  status: RangeStatus;
}

interface AnalyticsData {
  written: number;
  range: { min: number; max: number };
  scorecard: BookScorecard;
  verdict: OverallVerdict;
  verdictText: string;
  issues: BookIssue[];
  groups: IssueGroup[];
  systemic: number;
  actionableCount: number;
  /** Самая приоритетная причина с действием — для карточки «Следующий шаг». */
  nextStep: BookIssue | null;
  limitations: string[];
  metrics: ProseMetrics;
  /** Детерминированные замечания по прозе: клише, сравнения, сенсорика, финал. */
  proseQuality: BookProseQualityReport;
  tempoRows: TempoRow[];
  heat: HeatCell[];
  medianWords: number;
  quality: QualitySummary;
  topChapters: QualityPoint[];
  arcPoints: Array<{ number: number; title: string; score: number }>;
  arcPlateau: number;
}

function emptyMetrics(): ProseMetrics {
  return {
    hasText: false,
    words: 0,
    sentences: 0,
    wordsPerSentence: 0,
    dialogueSentences: 0,
    dialogueShare: 0,
  };
}

function buildQuality(chapters: Book['chapters']): QualitySummary {
  const points: QualityPoint[] = [];
  const revisionPairs: QualitySummary['revisionPairs'] = [];
  let remarkTotals: RevisionRemarkBreakdown = {};
  const choiceCounts = { original: 0, revision: 0, selected: 0, undecided: 0 };
  const experiment = new Map<
    RevisionChoice | 'undecided',
    { count: number; sum: number }
  >();
  for (const chapter of chapters) {
    const revision = chapter.run?.revision;
    if (revision?.remarks) remarkTotals = mergeRemarkBreakdown(remarkTotals, revision.remarks);
    if (revision) {
      if (revision.choice === 'original') choiceCounts.original += 1;
      else if (revision.choice === 'revision') choiceCounts.revision += 1;
      else if (revision.choice === 'selected') choiceCounts.selected += 1;
      else choiceCounts.undecided += 1;
    }
    const analysis: ChapterAnalysis | undefined = chapter.analysis;
    if (!analysis) continue;
    points.push({
      id: chapter.id,
      number: chapter.number,
      title: chapter.title,
      composite: analysis.composite,
      ...(chapter.previousAnalysis ? { previous: chapter.previousAnalysis.composite } : {}),
    });
    if (chapter.previousAnalysis) {
      revisionPairs.push({
        id: chapter.id,
        number: chapter.number,
        before: chapter.previousAnalysis.composite,
        after: analysis.composite,
        verdict: chapter.run?.revision?.verdict ?? qualityDeltaFromIndex(
          chapter.previousAnalysis.composite,
          analysis.composite
        ).verdict,
      });
      // Эксперимент Q1.5b: какая стратегия дала какую дельту. Это факт выбора,
      // а не оценка «правильности» — автор видит свои данные.
      const choice = chapter.run?.revision?.choice ?? 'undecided';
      const current = experiment.get(choice) ?? { count: 0, sum: 0 };
      experiment.set(choice, {
        count: current.count + 1,
        sum: current.sum + (analysis.composite - chapter.previousAnalysis.composite),
      });
    }
  }

  const average =
    points.length > 0
      ? Math.round(points.reduce((sum, point) => sum + point.composite, 0) / points.length)
      : 0;
  const deltas = points
    .filter(point => typeof point.previous === 'number')
    .map(point => point.composite - (point.previous as number));
  const trend: QualityVerdict | null =
    deltas.length === 0
      ? null
      : qualityDeltaFromIndex(
          0,
          deltas.reduce((sum, delta) => sum + delta, 0) / deltas.length
        ).verdict;

  return {
    points: [...points].sort((a, b) => a.number - b.number),
    average,
    trend,
    below: points.filter(point => point.composite < 55).sort((a, b) => a.composite - b.composite),
    revisionPairs,
    remarkUsefulness: (
      Object.entries(remarkTotals) as Array<
        [RevisionRemarkAgent, { offered: number; accepted: number }]
      >
    ).map(([agentId, stats]) => ({ agentId, ...stats })),
    choiceCounts,
    revisionExperiment: [...experiment.entries()].map(([choice, stats]) => ({
      choice,
      count: stats.count,
      avgDelta: stats.count > 0 ? Math.round((stats.sum / stats.count) * 10) / 10 : null,
    })),
  };
}

/** Считает все данные раздела. Никогда не бросает. */
export function useAnalyticsData(book: Book | null, extra: BookDiagnosticsExtra = {}): AnalyticsData {
  // Сигнатура по книге — под `useMemo`: строка на каждый рендер пересобиралась
  // даже при переключении секций, которые книгу не трогают.
  const wordSignature = useMemo(
    () =>
      book
        ? book.chapters.map(ch => `${ch.wordCount ?? 0}:${(ch.content || '').length}`).join(',')
        : '',
    [book]
  );

  return useMemo<AnalyticsData>(() => {
    if (!book) {
      return {
        written: 0,
        range: DEFAULT_CHAPTER_WORD_RANGE,
        scorecard: {
          criteria: [],
          written: 0,
          okCount: 0,
          failCount: 0,
          unknownCount: 0,
        },
        verdict: 'insufficient',
        verdictText: 'Недостаточно данных: главы ещё не написаны.',
        issues: [],
        groups: [],
        systemic: 0,
        actionableCount: 0,
        nextStep: null,
        limitations: [],
        metrics: emptyMetrics(),
        proseQuality: buildBookProseQualityReport([]),
        tempoRows: [],
        heat: [],
        medianWords: 0,
        quality: {
          points: [],
          average: 0,
          trend: null,
          below: [],
          revisionPairs: [],
          remarkUsefulness: [],
          choiceCounts: { original: 0, revision: 0, selected: 0, undecided: 0 },
          revisionExperiment: [],
        },
        topChapters: [],
        arcPoints: [],
        arcPlateau: 0,
      };
    }

    // «Написана» — вся глава пройдена, а не только текст (`utils/chapterProgress`).
    const written = countCompletedChapters(book);
    const range = resolveChapterWordRange(book);
    const chapters = book.chapters.filter(ch => (ch.content || '').trim().length > 0);

    // Метрики темпа считаются только по главам с текстом. Кэш по объекту главы:
    // сохранение одной главы не заставляет пересчитывать все остальные.
    const perChapter = chapters.map(ch => ({ chapter: ch, metrics: analyzeProseCached(ch) }));
    const totals = perChapter.reduce<ProseMetrics>(
      (sum, item) => ({
        hasText: sum.hasText || item.metrics.hasText,
        words: sum.words + item.metrics.words,
        sentences: sum.sentences + item.metrics.sentences,
        wordsPerSentence: 0,
        dialogueSentences: sum.dialogueSentences + item.metrics.dialogueSentences,
        dialogueShare: 0,
      }),
      emptyMetrics()
    );
    const metrics: ProseMetrics = totals.hasText
      ? {
          ...totals,
          wordsPerSentence: totals.words / Math.max(1, totals.sentences),
          dialogueShare: totals.dialogueSentences / Math.max(1, totals.sentences),
        }
      : emptyMetrics();

    const medianWords = median(chapters.map(ch => chapterVolume(ch).words));
    const scorecard = buildBookScorecard(book);
    const verdict = overallVerdict(scorecard);
    // Игнорированные причины в «Аналитике» скрыты: иначе автор, убравший
    // причину из бейджа, продолжал бы видеть её в вердикте и счётчиках. Вернуть
    // её можно в диалоге «Причины» («Показать игнорированные» → «Вернуть»).
    const issues = filterIgnoredIssues(collectBookIssues(book, extra), book.ignoredIssueKeys);
    const systemic = systemicCount(issues);
    const actionable = actionableIssues(issues);
    const actionableCount = actionable.length;
    // «Следующий шаг» — первая причина, у которой есть куда вести: причина без
    // действия не может быть шагом, её место — в реестре ниже.
    const nextStep = actionable.find(issue => !!issue.action) ?? null;

    const provenanceChapters = chapters.filter(ch => (ch.run?.stages.length ?? 0) > 0).length;
    const manualEdits = chapters.filter(
      ch =>
        ch.run?.textUpdatedAt !== undefined && ch.run.textUpdatedAt !== ch.contentUpdatedAt
    ).length;

    const quality = buildQuality(book.chapters);
    // Прозаические симптомы — по тому же тексту, что читает автор. Термины
    // приходят из словаря книги: «термин без опоры» иначе не отличить от любого
    // незнакомого слова.
    const proseQuality = buildBookProseQualityReport(
      chapters.map(ch => ({ id: ch.id, title: ch.title, text: ch.content ?? '' })),
      {
        terms: (book.terms ?? []).map(term => term.term.trim()).filter(Boolean),
        thresholds: proseThresholdsForLevel(resolveHumanizationLevel(book)),
      }
    );

    return {
      written,
      range,
      scorecard,
      verdict,
      verdictText: verdictLine(verdict, scorecard, systemic, issues.length),
      issues,
      groups: groupIssues(issues),
      systemic,
      actionableCount,
      nextStep,
      limitations: buildLimitations({
        book,
        manualEdits,
        provenanceChapters,
        promptAuditFailed: extra.promptAuditFailed,
      }),
      metrics,
      proseQuality,
      tempoRows: compareTempo(metrics, range, medianWords),
      heat: chapters.map(ch => ({
        id: ch.id,
        number: ch.number,
        title: ch.title,
        words: chapterVolume(ch).words,
        status: classifyChapterVolume(chapterVolume(ch).words, range),
      })),
      medianWords,
      quality,
      topChapters: [...quality.points].sort((a, b) => b.composite - a.composite).slice(0, 3),
      arcPoints: book.chapters
        .filter(ch => typeof ch.emotionalScore === 'number')
        .map(ch => ({ number: ch.number, title: ch.title, score: ch.emotionalScore as number })),
      arcPlateau: longestEqualRun(book.chapters.map(ch => ch.emotionalScore)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, wordSignature, extra.pipeline?.errors, extra.pipeline?.warnings, extra.promptAudit?.count, extra.failedRequests, extra.promptAuditFailed]);
}
