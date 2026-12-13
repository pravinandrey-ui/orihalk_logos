import { diffTokenArrays } from './diff/core';
import { diffStats, tokenizeWords } from './diff/tokens';
import type { RevisionPatch } from './patchApplier';
import { buildProseQualityReport } from './proseQuality';

/**
 * Бюджет ревизии: сколько текста модель вправе изменить, прежде чем это
 * перестаёт быть правкой и становится переписыванием.
 *
 * Причина простая: при адекватном исходнике ревизия часто «перекручивает» —
 * меняет то, что не сломано, добавляет сравнения и сенсорные детали. Бюджет не
 * запрещает большую правку, а переводит её в предложение: автор видит объём и
 * решает сам.
 */

export interface RevisionBudgetThresholds {
  /** Сколько патчей считать нормой. */
  maxPatches: number;
  /** Какая доля слов исходника может измениться. */
  maxChangedPercent: number;
  /** Сколько новых сравнений допустимо. */
  maxNewSimiles: number;
  /** Сколько новых сенсорных маркеров запаха допустимо. */
  maxNewSmellMarkers: number;
  /**
   * Ниже этого объёма бюджет не применяется: на коротком тестовом тексте любая
   * замена выглядит как 100% и даёт ложное «переписывание».
   */
  minWordsForBudget: number;
}

export const DEFAULT_REVISION_BUDGET: RevisionBudgetThresholds = {
  maxPatches: 12,
  maxChangedPercent: 35,
  maxNewSimiles: 2,
  maxNewSmellMarkers: 1,
  minWordsForBudget: 250,
};

export interface RevisionBudgetReport {
  patchCount: number;
  changedWords: number;
  changedPercent: number;
  newSimiles: number;
  newSmellMarkers: number;
  overBudget: boolean;
  reasons: string[];
}

function wordCount(text: string): number {
  return tokenizeWords(text).filter(token => !/^\s+$/u.test(token)).length;
}

function resolveThresholds(
  thresholds?: Partial<RevisionBudgetThresholds>
): RevisionBudgetThresholds {
  return { ...DEFAULT_REVISION_BUDGET, ...thresholds };
}

/**
 * Считает бюджет по паре «до/после».
 *
 * Если патчей нет, но текст изменился, это полная переработка: один «патч» и
 * фактический процент изменений. Если текст не изменился — ноль.
 */
export function checkRevisionBudget(
  original: string,
  revised: string,
  patches: RevisionPatch[] = [],
  thresholds?: Partial<RevisionBudgetThresholds>
): RevisionBudgetReport {
  const limits = resolveThresholds(thresholds);
  const wordsBefore = wordCount(original);
  const patchCount = patches.length > 0 ? patches.length : original === revised ? 0 : 1;
  const empty: RevisionBudgetReport = {
    patchCount,
    changedWords: 0,
    changedPercent: 0,
    newSimiles: 0,
    newSmellMarkers: 0,
    overBudget: false,
    reasons: [],
  };

  // Короткие тексты — тесты и служебные фрагменты: процент слишком шумный.
  if (wordsBefore < limits.minWordsForBudget) return empty;

  const stats = diffStats(diffTokenArrays(tokenizeWords(original), tokenizeWords(revised)));
  const changedWords = stats.added + stats.removed;
  const changedPercent = Math.round((changedWords / Math.max(1, wordsBefore)) * 1000) / 10;

  const before = buildProseQualityReport(original).metrics;
  const after = buildProseQualityReport(revised).metrics;
  const newSimiles = Math.max(0, after.similes - before.similes);
  const newSmellMarkers = Math.max(0, after.smellMarkers - before.smellMarkers);

  const reasons: string[] = [];
  if (patchCount > limits.maxPatches) {
    reasons.push(`правок ${patchCount} при бюджете ${limits.maxPatches}`);
  }
  if (changedPercent > limits.maxChangedPercent) {
    reasons.push(
      `изменено ${changedPercent}% слов при бюджете ${limits.maxChangedPercent}%`
    );
  }
  if (newSimiles > limits.maxNewSimiles) {
    reasons.push(`новых сравнений ${newSimiles} при бюджете ${limits.maxNewSimiles}`);
  }
  if (newSmellMarkers > limits.maxNewSmellMarkers) {
    reasons.push(
      `новых сенсорных маркеров ${newSmellMarkers} при бюджете ${limits.maxNewSmellMarkers}`
    );
  }

  return {
    patchCount,
    changedWords,
    changedPercent,
    newSimiles,
    newSmellMarkers,
    overBudget: reasons.length > 0,
    reasons,
  };
}
