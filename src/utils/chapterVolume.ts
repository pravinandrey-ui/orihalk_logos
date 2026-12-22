/**
 * Чистая логика «объёма главы»: диапазон слов, который задаёт пользователь и
 * который попадает в user-промпты Writer/Reviser (и во внешний контур).
 *
 * Модуль ничего не знает о сторах и React — это позволяет покрыть его
 * юнит-тестами и переиспользовать в мастере настройки, рабочей зоне и диалоге
 * внешнего чата. Тип `ChapterWordRange` живёт в `types/book`, чтобы не появилось
 * цикла utils → types.
 */
import { z } from 'zod';
import type { Book, ChapterWordRange } from '../types/book';
import { resolveChaptersPerStory, resolveStoryCount } from './collectionLimits';
import { isMainlineChapter } from './narrativeGraph';

/** Нижняя граница объёма главы (слов). */
export const CHAPTER_WORD_MIN = 100;
/** Верхняя граница объёма главы (слов). */
export const CHAPTER_WORD_MAX = 10000;
/** С этого значения объёма показываем предупреждение о лимитах провайдера. */
export const LONG_CHAPTER_WORD_THRESHOLD = 3000;

/** Дефолтный объём главы (романная глава) — используется, если у книги нет своего. */
export const DEFAULT_CHAPTER_WORD_RANGE: ChapterWordRange = { min: 800, max: 1600 };

interface ChapterVolumePreset {
  id: string;
  label: string;
  min: number;
  max: number;
}

/**
 * Быстрые пресеты объёма главы. Подписи описывают размер главы, а не формат
 * произведения: повесть и роман больше не спорят, у кого глава длиннее.
 * «Своё» — не пресет, а состояние UI.
 */
export const CHAPTER_VOLUME_PRESETS: ChapterVolumePreset[] = [
  { id: 'short', label: 'Короткая', min: 1000, max: 2000 },
  { id: 'medium', label: 'Средняя', min: 2000, max: 3500 },
  { id: 'long', label: 'Длинная', min: 3500, max: 6000 },
];

/** Дефолтный объём главы рассказа — используется, если пользователь выбрал «Рассказ». */
export const DEFAULT_STORY_CHAPTER_WORD_RANGE: ChapterWordRange = { min: 500, max: 1500 };

/** Сколько глав у рассказа по умолчанию: короткая форма, одна идея — несколько сцен. */
export const DEFAULT_STORY_CHAPTER_COUNT = 3;
/** Верхняя граница числа глав рассказа (более длинный текст — уже повесть). */
export const STORY_CHAPTER_COUNT_MAX = 3;

/** Схема валидации диапазона (используется как проверка инпутов в UI). */
export const ChapterWordRangeSchema = z
  .object({
    min: z.number().int().min(CHAPTER_WORD_MIN),
    max: z.number().int().max(CHAPTER_WORD_MAX),
  })
  .refine(r => r.min < r.max, { message: 'Минимум должен быть меньше максимума' });

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clampWords(value: number): number {
  return Math.min(CHAPTER_WORD_MAX, Math.max(CHAPTER_WORD_MIN, Math.round(value)));
}

/**
 * Нормализует произвольное значение в корректный диапазон: округляет, загоняет в
 * границы `[100, 10000]`, а при `min >= max` или нечисловых значениях возвращает
 * дефолт. Никогда не бросает — вызывающий код может доверять результату.
 */
export function normalizeChapterWordRange(value: unknown): ChapterWordRange {
  if (!value || typeof value !== 'object') return { ...DEFAULT_CHAPTER_WORD_RANGE };
  const raw = value as Partial<ChapterWordRange>;
  if (!isFiniteNumber(raw.min) || !isFiniteNumber(raw.max)) {
    return { ...DEFAULT_CHAPTER_WORD_RANGE };
  }
  const min = clampWords(raw.min);
  const max = clampWords(raw.max);
  if (min >= max) return { ...DEFAULT_CHAPTER_WORD_RANGE };
  return { min, max };
}

/**
 * Явно заданный автором диапазон главы или `undefined`, если объём не задан.
 * Нужен промптам: отсутствие ориентира не должно превращаться в скрытое
 * «800–1600 слов».
 */
export function resolveOptionalChapterWordRange(
  book: Book | null | undefined
): ChapterWordRange | undefined {
  const raw = book?.generationConfig?.chapterWordRange;
  if (!raw) return undefined;
  return normalizeChapterWordRange(raw);
}

/**
 * Диапазон для оценок и подсказок: явный из книги, иначе мягкий расчётный
 * дефолт. Для промптов используйте `resolveOptionalChapterWordRange`.
 */
export function resolveChapterWordRange(book: Book | null | undefined): ChapterWordRange {
  return resolveOptionalChapterWordRange(book) ?? { ...DEFAULT_CHAPTER_WORD_RANGE };
}

/** Человекочитаемый диапазон: `800–1600 сл.`. */
export function formatChapterWordRange(range: ChapterWordRange): string {
  return `${range.min}–${range.max} сл.`;
}

/** Подпись необязательного ориентира: число или честное «не задан». */
export function formatOptionalChapterWordRange(
  range: ChapterWordRange | undefined | null
): string {
  return range ? formatChapterWordRange(range) : 'не задан';
}

/** Число глав по умолчанию, если у книги нет настроек генерации. */
export const DEFAULT_TARGET_CHAPTER_COUNT = 5;

/**
 * Рабочая нижняя граница числа глав книги: меньше — структура не даёт места
 * развитию конфликта и линий. Это ориентир подсказки «Идеи книги» (мастер
 * настройки), а не предел: верхнюю границу даёт профиль типа произведения.
 */
export const MIN_BOOK_CHAPTERS_FOR_STRUCTURE = 12;

/**
 * «Написано» — главы **основной линии** с непустым текстом (та же мера, что в
 * `buildFinaleContext`). Планы без текста не считаются: пользователю ещё
 * предстоит их написать, а счётчик движения к финалу должен показывать прогресс
 * по готовому тексту.
 *
 * Варианты не считаются по решению: иначе автор, отводящий ветки, бесконечно
 * отодвигал бы собственный финал. Объём вариантов виден отдельно — в графе.
 */
export function countWrittenChapters(book: Book | null | undefined): number {
  if (!book?.chapters?.length) return 0;
  return book.chapters.filter(ch => isMainlineChapter(ch) && (ch.content || '').trim().length > 0)
    .length;
}

/** Целевое число глав книги: из `generationConfig`, иначе дефолт. Никогда не бросает. */
function resolveTargetChapterCount(book: Book | null | undefined): number {
  const raw = book?.generationConfig?.targetChapterCount;
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0
    ? Math.round(raw)
    : DEFAULT_TARGET_CHAPTER_COUNT;
}

/**
 * Значения «книжных» величин для плейсхолдеров промптов. Объём главы и число
 * глав живут только в настройках книги — промпты и интерфейс берут их отсюда.
 * Объёмы уровня агента (план 250–450 слов, отзыв 40–80 слов) сюда не входят:
 * это собственная специфика агента, а не объём главы.
 */
export interface PromptVariables {
  /** Диапазон объёма главы: `800–1600`. */
  chapterWords: string;
  /** Нижняя граница объёма главы. */
  chapterWordMin: string;
  /** Верхняя граница объёма главы. */
  chapterWordMax: string;
  /** Целевое число глав книги. */
  chapterCount: string;
  /** Сколько глав осталось написать до финала (`max(0, цель − написано)`). */
  chaptersToFinale: string;
  /** Номер финальной главы книги (целевое число глав). */
  finaleChapter: string;
  /** Число рассказов сборника (у книги/рассказа — 1: единица произведения). */
  storyCount: string;
  /** Глав в рассказе (у книги/рассказа — 1). */
  chaptersPerStory: string;
}

/** Плейсхолдеры книги: резолвятся из `generationConfig` (или дефолта). Никогда не бросает. */
export function resolvePromptVariables(book: Book | null | undefined): PromptVariables {
  const range = resolveOptionalChapterWordRange(book);
  const count = resolveTargetChapterCount(book);
  const written = countWrittenChapters(book);
  // Рассказы есть только у сборника: у книги и рассказа одна «единица», поэтому
  // плейсхолдеры остаются осмысленными и не ломают старые промпты.
  const isCollection = book?.kind === 'collection';
  return {
    chapterWords: range ? `${range.min}–${range.max}` : 'не задан',
    chapterWordMin: range ? String(range.min) : '',
    chapterWordMax: range ? String(range.max) : '',
    chapterCount: String(count),
    chaptersToFinale: String(Math.max(0, count - written)),
    finaleChapter: String(count),
    storyCount: String(isCollection ? resolveStoryCount(book) : 1),
    chaptersPerStory: String(isCollection ? resolveChaptersPerStory(book) : 1),
  };
}

/**
 * «Слов → токенов» для русской прозы — **по верхней границе**, не средняя.
 *
 * БПЕ-токенизаторы основных провайдеров режут кириллицу мельче латиницы: для
 * английской прозы эвристика «×1.3» ближе к реальности, для русской она
 * занижала оценку примерно в 1.8 раза. Поэтому константа одна и с обоснованием
 * (`~2.4 токена на слово`), а не размазана по вызывающим: любые изменения
 * считаются здесь и только здесь.
 *
 * Оценка всегда подписывается «≈» и словом «по верху» — контекст книги растёт с
 * главами, обещать точность нельзя.
 */
export function estimateWordsToTokens(words: number): number {
  if (!isFiniteNumber(words) || words <= 0) return 0;
  return Math.ceil(words * 2.4);
}

/** Длинная ли глава — повод предупредить о лимитах провайдера. */
export function isLongChapter(range: ChapterWordRange): boolean {
  return range.max > LONG_CHAPTER_WORD_THRESHOLD;
}
