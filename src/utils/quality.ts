import { CritiqueResult } from '../types/agent';
import type { ChapterAnalysis } from '../types/analysis';

/**
 * Веса подшкал критика при сведении в единый индекс 0..100.
 * Темп важнее всего, эмоции и диалоги — почти на одном уровне.
 */
export const QUALITY_WEIGHTS = {
  pacing: 0.35,
  dialogue: 0.3,
  emotional: 0.35,
} as const;

/**
 * Порог «просадки» сводного индекса (0..100). Оценки критика — целые 1..10 и
 * шумят, поэтому снижение в пределах порога считаем паритетом.
 */
export const QUALITY_DROP_THRESHOLD = 3;

/**
 * Средняя оценка подшкал критика (1..10), начиная с которой главу считаем уже
 * достаточно хорошей и пропускаем этап ревизии целиком.
 */
export const REVISION_SKIP_AVG_SCORE = 8;

function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 1;
  return Math.min(10, Math.max(1, score));
}

/** Переводит оценку 1..10 в индекс 0..100 (1 → 0, 10 → 100). */
function toIndex(score: number): number {
  return ((clampScore(score) - 1) / 9) * 100;
}

interface QualityBreakdown {
  pacing: number;
  dialogue: number;
  emotional: number;
  composite: number;
}

/** Подшкалы и сводный индекс (каждая метрика — 0..100). */
export function qualityBreakdown(critique: CritiqueResult): QualityBreakdown {
  const pacing = toIndex(critique.pacingScore);
  const dialogue = toIndex(critique.dialogueScore);
  const emotional = toIndex(critique.emotionalImpactScore);
  const composite =
    pacing * QUALITY_WEIGHTS.pacing +
    dialogue * QUALITY_WEIGHTS.dialogue +
    emotional * QUALITY_WEIGHTS.emotional;
  return {
    pacing: Math.round(pacing),
    dialogue: Math.round(dialogue),
    emotional: Math.round(emotional),
    composite: Math.round(composite),
  };
}

/** Сводный индекс качества текста 0..100 по оценкам критика. */
export function compositeQuality(critique: CritiqueResult): number {
  return qualityBreakdown(critique).composite;
}

/**
 * Среднее арифметическое трёх подшкал критика (1..10) без округления —
 * для вывода в логах используйте `toFixed(1)`. Если хоть одна подшкала не число,
 * возвращает `NaN`: любое сравнение с порогом тогда ложно, то есть ревизия
 * выполняется как обычно.
 */
export function averageCritiqueScore(critique: CritiqueResult): number {
  return (critique.pacingScore + critique.dialogueScore + critique.emotionalImpactScore) / 3;
}

export type QualityVerdict = 'better' | 'parity' | 'worse';

interface QualityDelta {
  before: number;
  after: number;
  /** after - before, знаковая дельта сводного индекса. */
  delta: number;
  verdict: QualityVerdict;
}

/**
 * Сравнение двух сводных индексов (0..100) — единственный расчёт «лучше/хуже».
 * Снижение больше порога — `worse` (сигнал откатить ревизию), рост больше
 * порога — `better`, иначе паритет.
 */
export function qualityDeltaFromIndex(
  before: number,
  after: number,
  threshold = QUALITY_DROP_THRESHOLD
): QualityDelta {
  const safeBefore = Number.isFinite(before) ? before : 0;
  const safeAfter = Number.isFinite(after) ? after : 0;
  const delta = safeAfter - safeBefore;

  let verdict: QualityVerdict = 'parity';
  if (delta > threshold) verdict = 'better';
  else if (delta < -threshold) verdict = 'worse';

  return { before: safeBefore, after: safeAfter, delta, verdict };
}

/** Сравнивает качество «до/после» по оценкам критика (через индексы). */
export function qualityDelta(
  before: CritiqueResult,
  after: CritiqueResult,
  threshold = QUALITY_DROP_THRESHOLD
): QualityDelta {
  return qualityDeltaFromIndex(compositeQuality(before), compositeQuality(after), threshold);
}

/**
 * Оценка главы для провенанса: та же арифметика, что у `qualityBreakdown` —
 * второй копии логики оценки нет.
 */
export function chapterAnalysisFromCritique(
  critique: CritiqueResult,
  agentId = 'critic',
  at = Date.now()
): ChapterAnalysis {
  const breakdown = qualityBreakdown(critique);
  return {
    composite: breakdown.composite,
    pacing: breakdown.pacing,
    dialogue: breakdown.dialogue,
    emotional: breakdown.emotional,
    at,
    agentId,
  };
}
