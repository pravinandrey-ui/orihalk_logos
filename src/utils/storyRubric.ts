/**
 * Рубрика качества единицы (глава/рассказ): 0–100 по детерминированным детекторам.
 *
 * Это нижний слой оценки: он ловит известный нейрослом (канон, канцелярщину,
 * рубленый диалог, клише, сенсорику). Положительный слой (голос, напряжение,
 * payoff) измеряется отдельно и здесь не представлен — рубрика отвечает «нет ли
 * мусора», а не «хороша ли проза».
 */
import type { Book } from '../types/book';
import { checkCanon, type CanonIssue } from './canonGate';
import { buildProseQualityReport, type ProseIssue } from './proseQuality';

/** Штраф за замечание по серьёзности. */
const SEVERITY_PENALTY: Record<string, number> = {
  P0: 20,
  P1: 8,
  P2: 3,
};

function canonPenalty(issue: CanonIssue): number {
  return SEVERITY_PENALTY[issue.severity] ?? 5;
}

function prosePenalty(issue: ProseIssue): number {
  return SEVERITY_PENALTY[issue.severity] ?? 5;
}

export interface ChapterScore {
  score: number;
  /** Нет замечаний P0. */
  passed: boolean;
  canonIssues: number;
  proseIssues: number;
}

/**
 * Оценка текста главы: 100 минус штрафы за канон и прозу. Никогда не бросает.
 */
export function scoreChapter(text: string, book: Book | null | undefined): ChapterScore {
  if (!text.trim()) return { score: 0, passed: false, canonIssues: 0, proseIssues: 0 };
  const canon = book ? checkCanon(text, book) : [];
  const prose = buildProseQualityReport(text).issues;
  let score = 100;
  for (const issue of canon) score -= canonPenalty(issue);
  for (const issue of prose) score -= prosePenalty(issue);
  score = Math.max(0, score);
  const hasP0 = [...canon, ...prose].some(issue => issue.severity === 'P0');
  const passed = !hasP0 && score >= CHAPTER_ACCEPTANCE_SCORE;
  return { score, passed, canonIssues: canon.length, proseIssues: prose.length };
}

/** Порог приёмки единицы: ниже — «нейрослоп, переписать». */
export const CHAPTER_ACCEPTANCE_SCORE = 75;
