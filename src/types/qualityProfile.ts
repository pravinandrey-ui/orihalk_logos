/**
 * Профиль качества книги: один источник для бюджета прозы, критика и ревизии.
 *
 * Жанр задаёт не «правила», а параметры: сколько сравнений допустимо, можно ли
 * абстракцию в сенсорике, какое время считать нормой. Один и тот же детектор
 * работает во всех жанрах; severity приходит из профиля.
 */
export type QualitySeverity = 'ban' | 'warn' | 'allow';

export type QualityTense = 'past' | 'present' | 'mixed';

export interface QualityProfile {
  primaryGenre: string;
  secondaryGenres: string[];

  /** Сравнений на 1 000 слов. */
  similesPer1000Words: number;
  /** Сравнений в одном абзаце. */
  similePerParagraph: number;
  /** Сенсорных маркеров запаха на 1 000 слов. */
  smellMarkersPer1000Words: number;

  /** Абстрактное существительное в сенсорной позиции. */
  abstractSensory: QualitySeverity;
  /** «— смесью A, B и C». */
  appositiveTriad: QualitySeverity;
  /** «тот самый, ни с чем не спутаемый». */
  doubleQualifier: QualitySeverity;

  tense: QualityTense;
  pov: string;

  lexiconBan: string[];
  allowedDevices: string[];
  antiPatterns: string[];
}
