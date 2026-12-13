import { buildProseQualityReport } from './report';
import type { ProseQualityOptions } from './types';

/**
 * Сравнение симптомов прозы «до/после» ревизии.
 *
 * Это стоп-сигнал, а не оценка: ревизия может формально применить патчи и при
 * этом добавить сравнений и клише. Порог в одно сравнение на 1 000 слов — допуск
 * на естественный шум, а не право ухудшать текст.
 */
export interface ProseQualityDelta {
  beforeIssues: number;
  afterIssues: number;
  beforeSimilesPer1000Words: number;
  afterSimilesPer1000Words: number;
  beforeSmellMarkersPer1000Words: number;
  afterSmellMarkersPer1000Words: number;
  /** Замечаний стало меньше (или столько же при меньшей плотности сравнений). */
  improved: boolean;
  /** Симптомов заметно больше: показываем предупреждение, но не блокируем. */
  worse: boolean;
}

export const PROSE_DELTA_SIMILE_TOLERANCE = 1;

export function compareProseQuality(
  original: string,
  revised: string,
  options: ProseQualityOptions = {}
): ProseQualityDelta {
  const before = buildProseQualityReport(original, options);
  const after = buildProseQualityReport(revised, options);
  const beforeIssues = before.issues.length;
  const afterIssues = after.issues.length;
  const beforeSimiles = before.metrics.similesPer1000Words;
  const afterSimiles = after.metrics.similesPer1000Words;

  return {
    beforeIssues,
    afterIssues,
    beforeSimilesPer1000Words: beforeSimiles,
    afterSimilesPer1000Words: afterSimiles,
    beforeSmellMarkersPer1000Words: before.metrics.smellMarkersPer1000Words,
    afterSmellMarkersPer1000Words: after.metrics.smellMarkersPer1000Words,
    improved: afterIssues < beforeIssues || (afterIssues === beforeIssues && afterSimiles < beforeSimiles),
    worse:
      afterIssues > beforeIssues ||
      afterSimiles > beforeSimiles + PROSE_DELTA_SIMILE_TOLERANCE,
  };
}
