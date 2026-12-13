/**
 * Метрики прозы: длина предложения, доля реплик, попадание главы в коридор.
 *
 * Это **оценка по тексту**, а не измерение литературного темпа: цифры считаются
 * регулярками, поэтому в интерфейсе они всегда стоят рядом со словом «оценка» и
 * с самими фактами. Модуль чистый (без React и сторов), поэтому деления на ноль
 * и пустой текст покрываются юнит-тестами.
 */

import type { ChapterWordRange } from '../types/book';

export interface ProseMetrics {
  /** true — в тексте есть хотя бы одно слово (иначе остальные поля нулевые). */
  hasText: boolean;
  words: number;
  sentences: number;
  /** Слов на предложение; при одном предложении — просто число слов. */
  wordsPerSentence: number;
  /** Предложения с репликой (тире в начале, кавычки-ёлочки, обычные кавычки). */
  dialogueSentences: number;
  /** Доля реплик 0..1 от всех предложений. */
  dialogueShare: number;
}

const EMPTY_METRICS: ProseMetrics = {
  hasText: false,
  words: 0,
  sentences: 0,
  wordsPerSentence: 0,
  dialogueSentences: 0,
  dialogueShare: 0,
};

/** Предложение с репликой: тире-реплика или кавычки. */
const DIALOGUE_PATTERN = /(^|\s)[—–-]\s|[«»"]/;

/** Считает метрики текста. Пустой текст даёт нули без деления на ноль. */
export function analyzeProse(text: string | null | undefined): ProseMetrics {
  const value = (text || '').trim();
  if (!value) return { ...EMPTY_METRICS };

  const words = value.split(/\s+/).filter(Boolean).length;
  // Терминаторы в конце строки тоже считаются: текст без точек — одно предложение.
  const sentences = value
    .split(/[.!?…]+/)
    .map(part => part.trim())
    .filter(Boolean);
  const sentenceCount = Math.max(1, sentences.length);
  const dialogueSentences = sentences.filter(part => DIALOGUE_PATTERN.test(part)).length;

  return {
    hasText: true,
    words,
    sentences: sentenceCount,
    wordsPerSentence: words / sentenceCount,
    dialogueSentences,
    dialogueShare: dialogueSentences / sentenceCount,
  };
}

/**
 * Кэш метрик по **идентичности объекта главы**.
 *
 * Стор обновляет книгу иммутабельно (`applyContentUpdate` возвращает новую
 * главу), поэтому изменившаяся глава — новый объект и считается заново, а
 * неизменившиеся попадают в кэш. Подпись из «важных» полей молча ломалась бы
 * при добавлении нового поля; здесь второго источника истины нет — значения
 * всё равно выводятся из главы.
 *
 * Возвращаемый объект общий для всех вызовов: `ProseMetrics` — значение только
 * для чтения, менять его на месте нельзя.
 */
const proseCache = new WeakMap<object, ProseMetrics>();

/** Метрики главы с кэшем по объекту главы. */
export function analyzeProseCached(chapter: { content?: string | null }): ProseMetrics {
  const cached = proseCache.get(chapter);
  if (cached) return cached;
  const metrics = analyzeProse(chapter.content);
  proseCache.set(chapter, metrics);
  return metrics;
}

/** Куда попадает значение относительно коридора. */
export type RangeStatus = 'below' | 'in-range' | 'above';

export function classifyRange(value: number, min: number, max: number): RangeStatus {
  if (!Number.isFinite(value)) return 'in-range';
  if (value < min) return 'below';
  if (value > max) return 'above';
  return 'in-range';
}

/** Идеальный темп в словах на предложение: короче — рвано, длиннее — тяжело. */
const SENTENCE_WORDS_RANGE = { min: 8, max: 18 } as const;
/** Идеальная доля реплик: повествование без диалога и «один диалог» одинаково плохи. */
const DIALOGUE_SHARE_RANGE = { min: 0.15, max: 0.55 } as const;

export interface TempoRow {
  id: 'sentence' | 'dialogue' | 'chapter';
  label: string;
  /** Фактическое значение строкой — рядом с оценкой, а не вместо неё. */
  fact: string;
  target: string;
  status: RangeStatus;
}

/**
 * Три парные полосы «факт vs цель»: слова на предложение, доля реплик, объём
 * главы. Без текста возвращает пустой список — карточка покажет пустое состояние.
 */
export function compareTempo(
  metrics: ProseMetrics,
  range: ChapterWordRange,
  chapterWords?: number
): TempoRow[] {
  if (!metrics.hasText) return [];
  const rows: TempoRow[] = [
    {
      id: 'sentence',
      label: 'Слов в предложении',
      fact: metrics.wordsPerSentence.toFixed(1),
      target: `${SENTENCE_WORDS_RANGE.min}–${SENTENCE_WORDS_RANGE.max}`,
      status: classifyRange(
        metrics.wordsPerSentence,
        SENTENCE_WORDS_RANGE.min,
        SENTENCE_WORDS_RANGE.max
      ),
    },
    {
      id: 'dialogue',
      label: 'Доля реплик',
      fact: `${Math.round(metrics.dialogueShare * 100)}%`,
      target: `${Math.round(DIALOGUE_SHARE_RANGE.min * 100)}–${Math.round(
        DIALOGUE_SHARE_RANGE.max * 100
      )}%`,
      status: classifyRange(
        metrics.dialogueShare,
        DIALOGUE_SHARE_RANGE.min,
        DIALOGUE_SHARE_RANGE.max
      ),
    },
  ];

  if (typeof chapterWords === 'number') {
    rows.push({
      id: 'chapter',
      label: 'Слов в главе',
      fact: String(Math.round(chapterWords)),
      target: `${range.min}–${range.max}`,
      status: classifyRange(chapterWords, range.min, range.max),
    });
  }

  return rows;
}

/** Глава в коридоре / ниже / выше — для heat-полосы по главам. */
export function classifyChapterVolume(words: number, range: ChapterWordRange): RangeStatus {
  return classifyRange(words, range.min, range.max);
}
