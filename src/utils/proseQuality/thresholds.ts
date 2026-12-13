import { DEFAULT_PROSE_THRESHOLDS } from './report';
import type { ProseQualityThresholds } from './types';

/**
 * Интенсивность проверки прозы. Совпадает по значениям с уровнем гуманизации
 * (`strict | balanced | off`), но не импортирует его: `utils/proseQuality`
 * остаётся чистым и не тянет стор настроек.
 */
export type ProseIntensity = 'strict' | 'balanced' | 'off';

/**
 * Бюджеты прозы по интенсивности.
 *
 * «Строго» ловит раньше, «выкл» — только грубые случаи: отключать детекторы
 * совсем нельзя, иначе автор теряет единственный измеримый сигнал. Жанровая
 * настройка — следующий шаг; это стартовая шкала, а не литературный закон.
 */
export function proseThresholdsForLevel(level: ProseIntensity): ProseQualityThresholds {
  switch (level) {
    case 'strict':
      return {
        ...DEFAULT_PROSE_THRESHOLDS,
        smellMarkersPer1000Words: 4,
        smellTemplates: 1,
        similesPer1000Words: 7,
        repeatedNgramMinCount: 3,
      };
    case 'off':
      return {
        ...DEFAULT_PROSE_THRESHOLDS,
        smellMarkersPer1000Words: 8,
        smellTemplates: 3,
        similesPer1000Words: 14,
        repeatedNgramMinCount: 4,
      };
    default:
      return { ...DEFAULT_PROSE_THRESHOLDS };
  }
}
