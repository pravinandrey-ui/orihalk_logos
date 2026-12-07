/**
 * Наблюдения стиля по загруженной книге — бесплатный, детерминированный шаг.
 *
 * Зачем: импорт писал текст, Библию и метаданные, но не создавал ни
 * `styleConfig` (манера, образцы, правила), ни `generationConfig` (объём главы,
 * число глав), ни `promptSetId` по жанру. Продолжение такой книги писалось
 * «типичным представителем жанра», а «расстояние до финала» считалось против
 * цели по умолчанию. Здесь — единственный источник этих чисел.
 *
 * Модуль чистый (без React и сторов): его читают и предпросмотр шага «Стиль», и
 * запись книги, поэтому предпросмотр не может разойтись с результатом.
 *
 * Модельное уточнение (агент `styleProfiler`) — отдельный, платный шаг; эта
 * эвристика остаётся обязательным фолбэком и работает при канале «Без ИИ».
 */
import type { BookGenerationConfig, BookStyleConfig, ChapterWordRange } from '../../types/book';
import type { PromptSetId } from '../../agents/prompts/sets/types';
import type { Tempo } from '../../data/schemas';
import type { ParsedChapter } from '../manuscriptImport/types';
import { countWords } from '../words';
import { normalizeChapterWordRange } from '../chapterVolume';
import { suggestedPromptSetId } from '../../data/workTypes';
import { canonicalizeGenre } from '../../data/genreAliases';
import { normalizeStyleRules } from '../styleRules';
import { STYLE_AVOID_MAX, STYLE_RULES_MAX } from '../../types/styleFeedback';
import { clampText } from './text';
import type { BookKind } from '../../types/book';

/** Сколько образцов держим в наблюдениях: автору хватает пяти. */
const SAMPLE_LIMIT = 5;
/** Минимум и максимум длины образца: короткая фраза не показывает манеру. */
const SAMPLE_MIN_CHARS = 90;
const SAMPLE_MAX_CHARS = 400;
/** Медиана объёма главы → диапазон ±15%: столько же, сколько просит автор. */
const RANGE_SPREAD = 0.15;

/** Подписи наблюдений — данные, а не строки по месту. */
export const STYLE_POV_LABELS = {
  first: 'первое лицо',
  third: 'третье лицо',
  mixed: 'смешанная',
  unknown: 'не определена',
} as const;

export const STYLE_TENSE_LABELS = {
  past: 'прошедшее',
  present: 'настоящее',
  mixed: 'смешанное',
  unknown: 'не определено',
} as const;

type StylePov = keyof typeof STYLE_POV_LABELS;
type StyleTense = keyof typeof STYLE_TENSE_LABELS;

/** Подпись «манера: третье лицо · прошедшее время» для сводок. */
export function formatStyleHints(hints: StyleHints | null | undefined): string {
  if (!hints) return 'Манера не определена — продолжение пойдёт по жанру';
  return [
    `манера: ${STYLE_POV_LABELS[hints.pov]}`,
    `${STYLE_TENSE_LABELS[hints.tense]} время`,
    `темп: ${hints.tempo}`,
    `диалог: ${hints.dialogueShare}%`,
    `фраза: ${hints.sentenceMedian} сл.`,
  ].join(' · ');
}

/** Наблюдения стиля: то, что шаг «Стиль» показывает и правит. */
export interface StyleHints {
  pov: StylePov;
  tense: StyleTense;
  tempo: Tempo;
  /** Доля диалога в процентах (0–100). */
  dialogueShare: number;
  /** Медианная длина фразы в словах. */
  sentenceMedian: number;
  /** Частота тире и многоточий: подпись «частые / редкие». */
  dashFrequency: 'частые' | 'редкие';
  /** Диапазон объёма главы, выведенный из медианы загруженных глав. */
  chapterWordRange: ChapterWordRange;
  /** Медиана объёма главы в словах — для честной подписи. */
  chapterWordsMedian: number;
  /** Сколько глав в загруженной части. */
  targetChapterCount: number;
  /** «Планирую продолжение»: сколько глав добавить к загруженным. */
  plannedExtraChapters: number;
  /** Использовать манеру при продолжении (галочка шага «Стиль»). */
  useStyle: boolean;
  /** Образец текста, который уходит в стилевой блок как «ваш образец». */
  userQuote: string;
  /** Кандидаты в образцы: кнопка «перегенерировать» листает их. */
  sampleOptions: string[];
  /** Индекс выбранного образца в `sampleOptions`. */
  sampleIndex: number;
  /** Правила книги (`styleConfig.styleRules`). */
  styleRules: string[];
  /** «Избегать» (`styleConfig.styleAvoid`). */
  styleAvoid: string[];
  /** Набор промптов по жанру — тот же резолвер, что в мастере настройки. */
  promptSetId?: PromptSetId;
  /** Пояснения «откуда число» — шаг показывает их, а не только значения. */
  notes: string[];
}

interface StyleHintsInput {
  chapters: ParsedChapter[];
  genre?: string;
  kind?: BookKind;
}

/** Первые слова и знаки конца фразы — по одному проходу. */
interface TextStats {
  first: number;
  third: number;
  past: number;
  present: number;
  sentences: number;
  sentenceWords: number[];
  dialogueLines: number;
  totalLines: number;
  dashes: number;
}

function collectStats(text: string): TextStats {
  const stats: TextStats = {
    first: 0,
    third: 0,
    past: 0,
    present: 0,
    sentences: 0,
    sentenceWords: [],
    dialogueLines: 0,
    totalLines: 0,
    dashes: 0,
  };
  const lower = text.toLowerCase();
  stats.first = (lower.match(/(?:^|[^\p{L}])(?:я|мне|меня|мной|мой|моя|моё|мои|мы|нас|нам)(?=[^\p{L}]|$)/gu) ?? []).length;
  stats.third = (lower.match(/(?:^|[^\p{L}])(?:он|она|оно|они|его|её|их|ему|ей|им)(?=[^\p{L}]|$)/gu) ?? []).length;
  // Границы слова — через `\p{L}`, а не `\b`: в JavaScript `\b` считает
  // словесными только латиницу, цифры и `_`, поэтому `\bслово\b` на кириллице
  // не срабатывает никогда (время повествования оставалось «не определено»).
  stats.past = (lower.match(/(?<![\p{L}])\p{L}{2,}(?:л|ла|ло|ли)(?:сь|ся)?(?![\p{L}])/gu) ?? []).length;
  stats.present = (
    lower.match(/(?<![\p{L}])\p{L}{2,}(?:ет|ёт|ит|ют|ат|ят|ешь|ишь|ует)(?:сь|ся)?(?![\p{L}])/gu) ?? []
  ).length;
  stats.dashes = (text.match(/[—–]|\.\.\./g) ?? []).length;

  for (const sentence of text.split(/[.!?…]+/)) {
    const words = sentence.trim().split(/\s+/).filter(Boolean).length;
    if (words === 0) continue;
    stats.sentences += 1;
    stats.sentenceWords.push(words);
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    stats.totalLines += 1;
    // Реплика: строка начинается с тире или целиком в кавычках.
    if (/^[—–-]\s/.test(trimmed) || /^[«"].{0,400}[»"]$/.test(trimmed)) stats.dialogueLines += 1;
  }
  return stats;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** Доля (0–1) по двум счётчикам; при пустых данных — `null`. */
function share(part: number, total: number): number | null {
  if (total <= 0) return null;
  return part / total;
}

/**
 * «Плотные» абзацы — кандидаты в образцы: не реплики, не служебные строки, не
 * заголовки. Первый такой абзац каждой главы достаточно длинный, чтобы
 * показать манеру, но не настолько, чтобы раздувать промпт.
 */
function collectSamples(chapters: ParsedChapter[]): string[] {
  const samples: string[] = [];
  for (const chapter of chapters) {
    const paragraphs = chapter.text.split(/\n{2,}/);
    for (const paragraph of paragraphs) {
      const text = paragraph.replace(/\s+/g, ' ').trim();
      if (text.length < SAMPLE_MIN_CHARS) continue;
      if (/^[—–-]\s/.test(text)) continue;
      if (/^[«"]/.test(text)) continue;
      if (/^\d+[.)]/.test(text)) continue;
      samples.push(clampText(text, SAMPLE_MAX_CHARS));
      break;
    }
    if (samples.length >= SAMPLE_LIMIT) break;
  }
  return samples;
}

/** Правило стиля из наблюдений: одно короткое предложение, а не абзац. */
function ruleFromTemplate(text: string): string {
  return normalizeStyleRules([text], STYLE_RULES_MAX)[0] ?? '';
}

/**
 * Наблюдения стиля по тексту книги. Никогда не бросает и не ходит в сеть:
 * пустая книга даёт честное «манера не определена».
 */
export function deriveStyleHints(input: StyleHintsInput): StyleHints {
  const { chapters } = input;
  const text = chapters.map(chapter => chapter.text).join('\n\n').slice(0, 200_000);
  const stats = collectStats(text);
  const notes: string[] = [];

  const firstShare = share(stats.first, stats.first + stats.third);
  const pov: StylePov =
    firstShare === null ? 'unknown' : firstShare > 0.6 ? 'first' : firstShare < 0.25 ? 'third' : 'mixed';
  const tenseShare = share(stats.past, stats.past + stats.present);
  const tense: StyleTense =
    tenseShare === null ? 'unknown' : tenseShare > 0.65 ? 'past' : tenseShare < 0.35 ? 'present' : 'mixed';

  const sentenceMedian = median(stats.sentenceWords);
  const tempo: Tempo =
    sentenceMedian === 0 ? 'средний' : sentenceMedian < 9 ? 'быстрый' : sentenceMedian <= 18 ? 'средний' : 'медленный';
  const dialogueShare =
    stats.totalLines > 0 ? Math.round((stats.dialogueLines / stats.totalLines) * 100) : 0;
  const dashFrequency = stats.dashes >= Math.max(8, text.length / 4000) ? 'частые' : 'редкие';

  const chapterWords = chapters.map(chapter => countWords(chapter.text)).filter(words => words > 0);
  const chapterWordsMedian = median(chapterWords);
  const chapterWordRange = normalizeChapterWordRange({
    min: Math.round(chapterWordsMedian * (1 - RANGE_SPREAD)),
    max: Math.round(chapterWordsMedian * (1 + RANGE_SPREAD)),
  });
  if (chapterWordsMedian > 0) {
    notes.push(
      `Объём главы: медиана загруженных глав ${chapterWordsMedian.toLocaleString('ru-RU')} сл.`
    );
  }
  if (sentenceMedian > 0) {
    notes.push(`Длина фразы: медиана ${sentenceMedian} сл.`);
  }

  const genre = canonicalizeGenre(input.genre ?? '', { silent: true });
  const promptSetId = suggestedPromptSetId({ genre, kind: input.kind });

  const sampleOptions = collectSamples(chapters);
  const styleRules = [
    ruleFromTemplate(
      pov === 'first'
        ? 'Держать первое лицо: рассказчик — участник событий, а не наблюдатель.'
        : 'Держать третье лицо: показывать сцену через героев, без всеведущего комментария.'
    ),
    ruleFromTemplate(
      tense === 'present'
        ? 'Держать настоящее время: события разворачиваются сейчас.'
        : 'Держать прошедшее время повествования.'
    ),
    ruleFromTemplate(
      dialogueShare >= 30
        ? 'Сцена держится на диалоге: реплики двигают конфликт, а не описывают его.'
        : 'Сцена держится на действии и детали, а не на объяснении.'
    ),
  ].filter(Boolean);
  const styleAvoid = [
    ruleFromTemplate('Не объяснять читателю то, что он уже видел в сцене.'),
    ruleFromTemplate('Не заканчивать главу моралью или пересказом произошедшего.'),
  ].filter(Boolean);

  return {
    pov,
    tense,
    tempo,
    dialogueShare,
    sentenceMedian,
    dashFrequency,
    chapterWordRange,
    chapterWordsMedian,
    targetChapterCount: chapters.length,
    plannedExtraChapters: 0,
    useStyle: pov !== 'unknown',
    userQuote: sampleOptions[0] ?? '',
    sampleOptions,
    sampleIndex: 0,
    styleRules: styleRules.slice(0, STYLE_RULES_MAX),
    styleAvoid: styleAvoid.slice(0, STYLE_AVOID_MAX),
    ...(promptSetId ? { promptSetId } : {}),
    notes,
  };
}

/** Имя синтетического профиля манеры: живёт в книге, каталог не правится. */
export const IMPORTED_STYLE_NAME = 'Манера загруженной книги';

/**
 * Наблюдения → `styleConfig` книги.
 *
 * Манера — снимок `styleProfile` (инвариант «каталог авторов v5 неизменяем»):
 * продолжение книги не зависит ни от каталога, ни от реестра пресетов. Правила и
 * «избегать» — те же поля, что у секретаря (`styleRules`/`styleAvoid`), поэтому
 * контролы работают без новых полей и без новых ключей хранения.
 */
export function buildImportedStyleConfig(
  hints: StyleHints | null | undefined,
  genre?: string
): BookStyleConfig | undefined {
  if (!hints) return undefined;
  const rules = normalizeStyleRules(hints.styleRules, STYLE_RULES_MAX);
  const avoid = normalizeStyleRules(hints.styleAvoid, STYLE_AVOID_MAX);
  const quote = hints.userQuote.trim();
  const selectedGenres = genre ? [canonicalizeGenre(genre, { silent: true })].filter(Boolean) : [];

  const base: BookStyleConfig = {
    selectedGenres,
    selectedAuthors: [],
    ...(rules.length > 0 ? { styleRules: rules } : {}),
    ...(avoid.length > 0 ? { styleAvoid: avoid } : {}),
  };
  if (!hints.useStyle) return base;

  const styleConfig: BookStyleConfig = {
    ...base,
    selectedAuthors: [
      {
        authorName: IMPORTED_STYLE_NAME,
        weight: 100,
        styleProfile: {
          rank: 1000,
          name: IMPORTED_STYLE_NAME,
          genres: {
            primary: selectedGenres[0] || 'Загруженная книга',
            market: [],
            techniques: [],
          },
          style: {
            syntax: `Фраза около ${hints.sentenceMedian || 12} слов; тире и многоточия — ${hints.dashFrequency}.`,
            lexicon: 'Лексика автора загруженной книги: держать её регистр и плотность деталей.',
            metaphor:
              hints.tempo === 'быстрый'
                ? 'Метафоры редкие и короткие: темп важнее украшения.'
                : 'Метафоры предметные, из вещного мира сцены.',
            tempo: hints.tempo,
            pov: STYLE_POV_LABELS[hints.pov],
            tonality: 'Тональность книги сохраняется: без пафоса и без иронии поверх текста.',
            ...(quote ? { sampleQuote: clampText(quote, 500), quoteSource: 'user-provided' as const } : {}),
            antiPatterns: avoid.length > 0 ? avoid.slice(0, 5) : ['Штампы и общие слова вместо деталей.'],
          },
          notable_works: [],
        },
      },
    ],
    ...(quote ? { userQuotes: { [IMPORTED_STYLE_NAME]: clampText(quote, 500) } } : {}),
  };
  return styleConfig;
}

/**
 * Наблюдения → `generationConfig` книги: объём главы и число глав.
 *
 * `steps` пустые намеренно: состав этапов — решение автора и мастера настройки,
 * а импорт отвечает только за объём и рамку книги.
 */
export function buildImportedGenerationConfig(
  hints: StyleHints | null | undefined,
  chapterCount: number
): BookGenerationConfig | undefined {
  if (!hints) return undefined;
  const extra = Math.max(0, Math.round(hints.plannedExtraChapters));
  return {
    steps: [],
    targetChapterCount: Math.max(1, chapterCount + extra),
    pauseBetweenChapters: false,
    chapterWordRange: normalizeChapterWordRange(hints.chapterWordRange),
  };
}

/** Строка сводки шага «Результат»: что именно уедет в промпты. */
export function styleHintsSummary(
  hints: StyleHints | null | undefined,
  promptSetLabel?: string
): string {
  if (!hints) return 'Стиль: не определён — продолжение пойдёт по жанру.';
  const set = promptSetLabel ? ` · набор «${promptSetLabel}»` : '';
  const range = `${hints.chapterWordRange.min}–${hints.chapterWordRange.max} сл.`;
  return `Стиль: ${hints.useStyle ? 'по тексту книги' : 'без манеры'} · объём главы ${range}${set}`;
}
