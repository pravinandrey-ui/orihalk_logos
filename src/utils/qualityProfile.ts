/**
 * Слияние жанрового профиля качества с книгой и гуманизацией.
 *
 * Порядок: база → жанр → гуманизация → канон книги. Авторское переопределение
 * (`book.canon.quality`) всегда последнее. Один профиль питает writer, critic,
 * reviser и детекторы — иначе они спорят о том, что считать перегрузом.
 */
import type { Book } from '../types/book';
import type { QualityProfile, QualitySeverity, QualityTense } from '../types/qualityProfile';
import type { ProseQualityOptions } from './proseQuality';
import { canonicalizeGenre } from '../data/genreAliases';
import { resolveHumanizationLevel } from './humanizationLevel';

interface GenreQuality {
  similesPer1000Words: number;
  similePerParagraph: number;
  smellMarkersPer1000Words: number;
  abstractSensory: QualitySeverity;
  appositiveTriad: QualitySeverity;
  doubleQualifier: QualitySeverity;
  allowedDevices: string[];
  antiPatterns: string[];
}

const BASE: GenreQuality = {
  similesPer1000Words: 9,
  similePerParagraph: 1,
  smellMarkersPer1000Words: 5,
  abstractSensory: 'warn',
  appositiveTriad: 'warn',
  doubleQualifier: 'warn',
  allowedDevices: [],
  antiPatterns: [],
};

/**
 * Стартовые профили. Это не «закон жанра», а точка калибровки: значения можно
 * менять в `book.canon.quality`, не трогая код.
 */
const GENRE_QUALITY: Record<string, Partial<GenreQuality>> = {
  'Городское фэнтези': {
    similesPer1000Words: 11,
    similePerParagraph: 1,
    abstractSensory: 'warn',
    antiPatterns: ['острословие ради острословия', 'быт без ставки'],
  },
  'Магический реализм': {
    similesPer1000Words: 13,
    similePerParagraph: 2,
    smellMarkersPer1000Words: 6,
    abstractSensory: 'warn',
    appositiveTriad: 'warn',
    allowedDevices: ['magical-realism-abstract'],
  },
  Детектив: {
    similesPer1000Words: 7,
    similePerParagraph: 1,
    smellMarkersPer1000Words: 4,
    abstractSensory: 'ban',
    appositiveTriad: 'ban',
    antiPatterns: ['улика после разгадки', 'рояль в кустах'],
  },
  Триллер: {
    similesPer1000Words: 8,
    similePerParagraph: 1,
    abstractSensory: 'warn',
    antiPatterns: ['пассивный герой', 'фальшивый дедлайн'],
  },
  Хоррор: {
    similesPer1000Words: 10,
    similePerParagraph: 2,
    smellMarkersPer1000Words: 8,
    abstractSensory: 'warn',
    appositiveTriad: 'warn',
    allowedDevices: ['horror-sensory-overload'],
  },
  'Эпическое фэнтези': {
    similesPer1000Words: 14,
    similePerParagraph: 2,
    smellMarkersPer1000Words: 6,
    abstractSensory: 'warn',
    appositiveTriad: 'allow',
    allowedDevices: ['epic-triad'],
  },
  'Научная фантастика': {
    similesPer1000Words: 7,
    similePerParagraph: 1,
    smellMarkersPer1000Words: 4,
    abstractSensory: 'ban',
    appositiveTriad: 'ban',
    antiPatterns: ['новум без пределов', 'technobabble вместо сцены'],
  },
  'Детская литература': {
    similesPer1000Words: 5,
    similePerParagraph: 1,
    smellMarkersPer1000Words: 4,
    abstractSensory: 'ban',
    appositiveTriad: 'ban',
    doubleQualifier: 'ban',
  },
  Романтика: {
    similesPer1000Words: 10,
    similePerParagraph: 1,
    abstractSensory: 'warn',
    antiPatterns: ['insta-love', 'токсичность как химия'],
  },
};

function splitGenres(book: Book): string[] {
  const explicit = book.canon?.primaryGenre ? [book.canon.primaryGenre] : [];
  const fromField = (book.genre || '')
    .split(/[,/]/)
    .map(item => item.trim())
    .filter(Boolean);
  const secondary = book.canon?.secondaryGenres || [];
  const all = [...explicit, ...fromField, ...secondary]
    .map(item => canonicalizeGenre(item))
    .filter(Boolean);
  return Array.from(new Set(all));
}

function severityForHumanization(
  level: ReturnType<typeof resolveHumanizationLevel>,
  value: QualitySeverity
): QualitySeverity {
  if (level === 'strict') return value === 'allow' ? 'warn' : 'ban';
  if (level === 'off') return value === 'ban' ? 'warn' : 'allow';
  return value;
}

/** Собирает профиль книги из жанра, гуманизации и авторских переопределений. */
export function resolveQualityProfile(book: Book | null | undefined): QualityProfile {
  const genres = book ? splitGenres(book) : [];
  const primaryGenre = genres[0] || 'Современная проза';
  const secondaryGenres = genres.slice(1);

  // Первый жанр задаёт профиль целиком (иначе база 9 всегда срезала бы
  // «щедрый» жанр). Вторичные только ужесточают: min по числам, ban по severity.
  const primaryPatch = GENRE_QUALITY[primaryGenre] || {};
  const merged: GenreQuality = {
    ...BASE,
    ...primaryPatch,
    allowedDevices: [...(primaryPatch.allowedDevices || [])],
    antiPatterns: [...(primaryPatch.antiPatterns || [])],
  };
  for (const genre of secondaryGenres) {
    const patch = GENRE_QUALITY[genre];
    if (!patch) continue;
    merged.similesPer1000Words = Math.min(
      merged.similesPer1000Words,
      patch.similesPer1000Words ?? merged.similesPer1000Words
    );
    merged.similePerParagraph = Math.min(
      merged.similePerParagraph,
      patch.similePerParagraph ?? merged.similePerParagraph
    );
    merged.smellMarkersPer1000Words = Math.min(
      merged.smellMarkersPer1000Words,
      patch.smellMarkersPer1000Words ?? merged.smellMarkersPer1000Words
    );
    if (patch.abstractSensory === 'ban') merged.abstractSensory = 'ban';
    if (patch.appositiveTriad === 'ban') merged.appositiveTriad = 'ban';
    if (patch.doubleQualifier === 'ban') merged.doubleQualifier = 'ban';
    merged.allowedDevices = Array.from(new Set([...merged.allowedDevices, ...(patch.allowedDevices || [])]));
    merged.antiPatterns = Array.from(new Set([...merged.antiPatterns, ...(patch.antiPatterns || [])]));
  }

  const level = resolveHumanizationLevel(book);
  const humanized: GenreQuality = {
    ...merged,
    similesPer1000Words:
      level === 'strict'
        ? Math.max(3, merged.similesPer1000Words - 2)
        : level === 'off'
          ? merged.similesPer1000Words + 4
          : merged.similesPer1000Words,
    abstractSensory: severityForHumanization(level, merged.abstractSensory),
    appositiveTriad: severityForHumanization(level, merged.appositiveTriad),
    doubleQualifier: severityForHumanization(level, merged.doubleQualifier),
  };

  const tense: QualityTense = book?.canon?.tense || 'past';
  const override = book?.canon?.quality || {};

  return {
    primaryGenre,
    secondaryGenres,
    similesPer1000Words: override.similesPer1000Words ?? humanized.similesPer1000Words,
    similePerParagraph: override.similePerParagraph ?? humanized.similePerParagraph,
    smellMarkersPer1000Words: override.smellMarkersPer1000Words ?? humanized.smellMarkersPer1000Words,
    abstractSensory: override.abstractSensory ?? humanized.abstractSensory,
    appositiveTriad: override.appositiveTriad ?? humanized.appositiveTriad,
    doubleQualifier: override.doubleQualifier ?? humanized.doubleQualifier,
    tense: override.tense ?? tense,
    pov: override.pov ?? book?.canon?.pov ?? 'первое лицо',
    lexiconBan: override.lexiconBan ?? book?.canon?.lexicon?.ban ?? [],
    allowedDevices: override.allowedDevices ?? humanized.allowedDevices,
    antiPatterns: override.antiPatterns ?? humanized.antiPatterns,
  };
}

/** Превращает профиль в опции детектора/критика. */
export function toProseQualityOptions(profile: QualityProfile): ProseQualityOptions {
  return {
    thresholds: {
      similesPer1000Words: profile.similesPer1000Words,
      similePerParagraph: profile.similePerParagraph,
      smellMarkersPer1000Words: profile.smellMarkersPer1000Words,
    },
    abstractSensorySeverity:
      profile.abstractSensory === 'ban' ? 'P0' : profile.abstractSensory === 'allow' ? 'off' : 'P1',
    appositiveTriadSeverity:
      profile.appositiveTriad === 'ban' ? 'P0' : profile.appositiveTriad === 'allow' ? 'off' : 'P1',
    doubleQualifierSeverity:
      profile.doubleQualifier === 'ban' ? 'P0' : profile.doubleQualifier === 'allow' ? 'off' : 'P2',
  };
}

/** Человеческие подписи для жанровых разрешений; неизвестный id остаётся как есть. */
const DEVICE_LABELS: Record<string, string> = {
  'magical-realism-abstract': 'абстрактная сенсорика как приём магического реализма',
  'horror-sensory-overload': 'плотная сенсорная деталь в хорроре',
  'epic-triad': 'эпическая триада в описании',
};

function deviceLabel(id: string): string {
  return DEVICE_LABELS[id] ?? id;
}

const BAD_SENSORY_EXAMPLE =
  'Кухня пахла остывшим чаем и тем специфическим, ни с чем не спутаемым запахом усталости — смесью линолеума, чужой пыли и надежды, что завтра будет лучше.';
const GOOD_SENSORY_EXAMPLE =
  'Кухня пахла остывшим чаем и мокрой тряпкой. На столе лежала стопка тетрадей, у чашки был отбит край.';

/**
 * Блок бюджета прозы для писателя.
 *
 * `omitTense`/`omitLexicon` — когда рядом уже стоит блок канона с теми же
 * фактами. Два разных «время повествования» или два «не использовать» в одном
 * промпте — не усиление, а противоречие: модель выбирает одно из двух.
 */
export function buildQualityProfileBlock(
  profile: QualityProfile,
  options: { omitTense?: boolean; omitLexicon?: boolean } = {}
): string {
  const lines: string[] = [
    '[ПРОФИЛЬ КАЧЕСТВА ПРОЗЫ]',
    `Сравнений: не больше ${profile.similesPer1000Words} на 1 000 слов и ${profile.similePerParagraph} на абзац.`,
    `Сенсорных деталей запаха: не больше ${profile.smellMarkersPer1000Words} на 1 000 слов.`,
  ];
  if (!options.omitTense) {
    lines.push(
      `Время повествования: ${profile.tense === 'past' ? 'прошедшее' : profile.tense === 'present' ? 'настоящее' : 'смешанное'}.`
    );
  }
  if (profile.abstractSensory !== 'allow') {
    lines.push(
      profile.abstractSensory === 'ban'
        ? 'Запрещено: абстрактное существительное в позиции запаха/вкуса/звука («запах усталости», «вкус надежды»).'
        : 'Осторожно: абстракция в сенсорной позиции — не больше одного раза на главу и только как осознанный приём.'
    );
  }
  if (profile.appositiveTriad === 'ban') {
    lines.push('Запрещено: «— смесью A, B и C» и подобные триады в описании.');
  }
  if (profile.doubleQualifier === 'ban') {
    lines.push('Запрещено: «тот самый, ни с чем не спутаемый», «особенный, уникальный».');
  }
  if (!options.omitLexicon && profile.lexiconBan.length > 0) {
    lines.push(`Не использовать: ${profile.lexiconBan.join(', ')}.`);
  }
  if (profile.allowedDevices.length > 0) {
    lines.push(
      `Разрешённые жанровые приёмы (не считать дефектом): ${profile.allowedDevices
        .map(deviceLabel)
        .join('; ')}.`
    );
  }
  if (profile.antiPatterns.length > 0) {
    lines.push(`Жанровые штампы, которых избегать: ${profile.antiPatterns.join('; ')}.`);
  }
  if (profile.abstractSensory !== 'allow' || profile.appositiveTriad !== 'allow') {
    lines.push(`Так не писать: «${BAD_SENSORY_EXAMPLE}»`);
    lines.push(`Лучше: «${GOOD_SENSORY_EXAMPLE}»`);
  }
  return lines.join('\n');
}
