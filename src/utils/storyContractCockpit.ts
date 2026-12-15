/**
 * Редакторский пульт (Story Editor / Editorial Cockpit): сводный слой чтения.
 *
 * Собирает из уже существующих детерминированных проверок одну модель:
 * карту актов, карту сюжетных линий с обязательствами, главы с проблемами и
 * сводку нерешённых замечаний. Ничего не пишет в книгу и не вызывает модель;
 * редакторский пульт — навигация по проблемам, а не второй источник правды.
 */
import type { Book } from '../types/book';
import type { BookAct } from '../types/plotLine';
import { isPlotLineClosedStatus, type PlotLine } from '../types/entities';
import { collectBookIssues } from './bookDiagnostics';
import type { BookIssue } from './bookIssue';
import { filterIgnoredIssues } from './bookIssue';
import { checkCanon } from './canonGate';
import { evaluatePlanGate } from './planGate';
import { buildProseQualityReport } from './proseQuality';
import { validateScenePlan } from './scenePlan';
import {
  normalizeObligations,
  resolveBookActs,
  scenePlanSearchText,
  textMentionsPlotLine,
} from './storyContract';

export type CockpitIssueSource = 'plan' | 'canon' | 'prose' | 'scene' | 'diagnostics' | 'comments';

export interface CockpitIssue {
  code: string;
  source: CockpitIssueSource;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  chapterId?: string;
  chapterNumber?: number;
}

export interface CockpitChapterRow {
  id: string;
  number: number;
  title: string;
  actNumber: number | null;
  actTitle?: string;
  beat?: string;
  uniqueAction?: string;
  powerShift?: string;
  words: number;
  hasText: boolean;
  hasPlan: boolean;
  sceneIssues: number;
  planIssues: number;
  canonIssues: number;
  proseIssues: number;
  openComments: number;
  issues: CockpitIssue[];
}

export interface CockpitLine {
  id: string;
  name: string;
  description: string;
  scope: 'book' | 'series';
  status: PlotLine['status'];
  importance?: PlotLine['importance'];
  open: boolean;
  mustAdvance: string[];
  mustReveal: string[];
  advanceChapters: number[];
  resolveChapters: number[];
  mentionedChapters: number[];
  firstChapterId?: string;
}

export interface EditorialCockpit {
  acts: BookAct[];
  chapters: CockpitChapterRow[];
  lines: CockpitLine[];
  issues: CockpitIssue[];
  summary: {
    chapters: number;
    written: number;
    progressPercent: number;
    openLines: number;
    criticalIssues: number;
    warningIssues: number;
    sceneGaps: number;
    openComments: number;
  };
}

function issueFromPlanGate(
  code: string,
  severity: 'P0' | 'P1',
  message: string
): CockpitIssue {
  return {
    code,
    source: 'plan',
    severity: severity === 'P0' ? 'critical' : 'warning',
    title: message,
  };
}

function issueFromBookIssue(issue: BookIssue): CockpitIssue {
  return {
    code: issue.code,
    source: 'diagnostics',
    severity: issue.severity,
    title: issue.title,
    ...(issue.chapterId ? { chapterId: issue.chapterId } : {}),
    ...(issue.chapterNumber ? { chapterNumber: issue.chapterNumber } : {}),
  };
}

function chapterById(book: Book) {
  const map = new Map<number, { id: string; number: number; title: string }>();
  for (const chapter of book.chapters) {
    map.set(chapter.number, {
      id: chapter.id,
      number: chapter.number,
      title: chapter.title?.trim() || `Глава ${chapter.number}`,
    });
  }
  return map;
}

function actForChapter(acts: BookAct[], chapterNumber: number): BookAct | undefined {
  return acts.find(act => chapterNumber >= act.fromChapter && chapterNumber <= act.toChapter);
}

/** Собирает модель редакторского пульта. Никогда не бросает. */
export function buildEditorialCockpit(book: Book | null | undefined): EditorialCockpit {
  if (!book) {
    return {
      acts: [],
      chapters: [],
      lines: [],
      issues: [],
      summary: {
        chapters: 0,
        written: 0,
        progressPercent: 0,
        openLines: 0,
        criticalIssues: 0,
        warningIssues: 0,
        sceneGaps: 0,
        openComments: 0,
      },
    };
  }

  const acts = resolveBookActs(book);
  const terms = (book.terms ?? []).map(term => term.term.trim()).filter(Boolean);
  const diagnostics = filterIgnoredIssues(collectBookIssues(book), book.ignoredIssueKeys);
  const diagnosticByChapter = new Map<string, CockpitIssue[]>();
  for (const issue of diagnostics) {
    if (!issue.chapterId) continue;
    const list = diagnosticByChapter.get(issue.chapterId) ?? [];
    list.push(issueFromBookIssue(issue));
    diagnosticByChapter.set(issue.chapterId, list);
  }

  const ordered = [...book.chapters].sort((left, right) => left.number - right.number);
  const chapters: CockpitChapterRow[] = ordered.map(chapter => {
    const issues: CockpitIssue[] = [];
    const text = (chapter.content ?? '').trim();
    const hasText = text.length > 0;
    const hasPlan = (chapter.plan ?? '').trim().length > 0;

    const planIssues = evaluatePlanGate(book, chapter.number);
    for (const item of planIssues) {
      const converted = issueFromPlanGate(item.code, item.severity, item.message);
      issues.push({
        ...converted,
        chapterId: chapter.id,
        chapterNumber: chapter.number,
      });
    }

    const sceneGaps = chapter.scenePlan ? validateScenePlan(chapter.scenePlan) : [];
    const p0Gaps = sceneGaps.filter(gap => gap.severity === 'P0');
    if (p0Gaps.length > 0) {
      issues.push({
        code: 'scene-card-gaps',
        source: 'scene',
        severity: 'warning',
        title: `Глава ${chapter.number}: карточка сцены неполная — ${p0Gaps
          .map(gap => gap.message)
          .join(' ')}`,
        chapterId: chapter.id,
        chapterNumber: chapter.number,
      });
    }

    const canonIssues = hasText ? checkCanon(text, book) : [];
    for (const canonIssue of canonIssues.slice(0, 4)) {
      issues.push({
        code: canonIssue.code,
        source: 'canon',
        severity:
          canonIssue.severity === 'P0'
            ? 'critical'
            : canonIssue.severity === 'P1'
              ? 'warning'
              : 'info',
        title: `Глава ${chapter.number}: ${canonIssue.message}`,
        chapterId: chapter.id,
        chapterNumber: chapter.number,
      });
    }

    const proseIssues = hasText
      ? buildProseQualityReport(text, { terms }).issues
      : [];
    for (const proseIssue of proseIssues.filter(item => item.severity !== 'P2').slice(0, 3)) {
      issues.push({
        code: proseIssue.kind,
        source: 'prose',
        severity: proseIssue.severity === 'P0' ? 'critical' : 'warning',
        title: `Глава ${chapter.number}: ${proseIssue.message}`,
        chapterId: chapter.id,
        chapterNumber: chapter.number,
      });
    }

    const openComments = (chapter.reviewComments ?? []).filter(
      comment => comment.status === 'open'
    ).length;
    if (openComments > 0) {
      issues.push({
        code: 'review-comment-open',
        source: 'comments',
        severity: 'warning',
        title: `Глава ${chapter.number}: нерешённых замечаний — ${openComments}`,
        chapterId: chapter.id,
        chapterNumber: chapter.number,
      });
    }

    issues.push(...(diagnosticByChapter.get(chapter.id) ?? []));

    const act = actForChapter(acts, chapter.number);
    return {
      id: chapter.id,
      number: chapter.number,
      title: chapter.title?.trim() || `Глава ${chapter.number}`,
      actNumber: act?.number ?? null,
      ...(act ? { actTitle: act.title } : {}),
      ...(chapter.scenePlan?.beat ? { beat: chapter.scenePlan.beat } : {}),
      ...(chapter.scenePlan?.uniqueAction
        ? { uniqueAction: chapter.scenePlan.uniqueAction }
        : {}),
      ...(chapter.scenePlan?.powerShift ? { powerShift: chapter.scenePlan.powerShift } : {}),
      words: chapter.wordCount ?? 0,
      hasText,
      hasPlan,
      sceneIssues: sceneGaps.filter(gap => gap.severity === 'P0').length,
      planIssues: planIssues.length,
      canonIssues: canonIssues.length,
      proseIssues: proseIssues.length,
      openComments,
      issues,
    };
  });

  const chapterRefs = chapterById(book);
  const lines: CockpitLine[] = (book.entities?.plotLines ?? []).map(line => {
    const advanceChapters: number[] = [];
    const resolveChapters: number[] = [];
    const mentionedChapters: number[] = [];
    for (const chapter of ordered) {
      const scene = chapter.scenePlan;
      const sceneText = scenePlanSearchText(scene);
      const planText = chapter.plan || '';
      if (scene && textMentionsPlotLine(scene.advances || '', line)) {
        advanceChapters.push(chapter.number);
      }
      if (scene && textMentionsPlotLine(scene.resolves || '', line)) {
        resolveChapters.push(chapter.number);
      }
      if (
        textMentionsPlotLine(sceneText, line) ||
        textMentionsPlotLine(planText, line) ||
        (chapter.content ?? '').length > 0 && textMentionsPlotLine(chapter.content, line)
      ) {
        mentionedChapters.push(chapter.number);
      }
    }
    const firstNumber = advanceChapters[0] ?? resolveChapters[0] ?? mentionedChapters[0];
    const firstRef = firstNumber ? chapterRefs.get(firstNumber) : undefined;
    return {
      id: line.id,
      name: line.name,
      description: line.description || '',
      scope: line.scope ?? 'book',
      status: line.status,
      ...(line.importance ? { importance: line.importance } : {}),
      open: !isPlotLineClosedStatus(line.status),
      mustAdvance: normalizeObligations(line.mustAdvance),
      mustReveal: normalizeObligations(line.mustReveal),
      advanceChapters,
      resolveChapters,
      mentionedChapters,
      ...(firstRef ? { firstChapterId: firstRef.id } : {}),
    };
  });

  const allIssues = [
    ...chapters.flatMap(chapter => chapter.issues),
    ...diagnostics
      .filter(issue => !issue.chapterId)
      .map(issueFromBookIssue),
  ];
  const rank = { critical: 0, warning: 1, info: 2 } as const;
  allIssues.sort(
    (left, right) =>
      rank[left.severity] - rank[right.severity] ||
      (left.chapterNumber ?? 0) - (right.chapterNumber ?? 0)
  );
  const written = chapters.filter(chapter => chapter.hasText).length;
  const summary = {
    chapters: chapters.length,
    written,
    progressPercent: chapters.length > 0 ? Math.round((written / chapters.length) * 100) : 0,
    openLines: lines.filter(line => line.open).length,
    criticalIssues: allIssues.filter(issue => issue.severity === 'critical').length,
    warningIssues: allIssues.filter(issue => issue.severity === 'warning').length,
    sceneGaps: chapters.reduce((sum, chapter) => sum + chapter.sceneIssues, 0),
    openComments: chapters.reduce((sum, chapter) => sum + chapter.openComments, 0),
  };

  return { acts, chapters, lines, issues: allIssues, summary };
}
