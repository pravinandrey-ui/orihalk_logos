/**
 * Чистая логика иерархического саммари произведения.
 *
 * Уровень 1 — «арки»: подряд идущие главы с саммари сворачиваются в одну сводку,
 * когда их суммарный объём становится соизмерим с целой главой текста
 * (`resolveChapterWordRange(book).max`, дефолт 1600 слов). Не свёрнутый остаток
 * («хвост») попадает в тело саммари, но не в арки.
 * Уровень 2 — полное саммари: шапка-каркас (жанры, авторы, тон, образец,
 * аудитория, статистика) + тело арок/хвоста.
 *
 * Модуль не знает ни React, ни сторы: сборка всегда детерминированная, ИИ —
 * отдельный аддитивный слой поверх драфта (`runWorkSummarizer`).
 */
import {
  Book,
  BookGenerationConfig,
  BookKind,
  BookStyleConfig,
  Chapter,
  GenerationChannel,
  GenerationStepId,
  TARGET_AUDIENCE_AGE_LABELS,
  TargetAudience,
} from '../types/book';
import {
  ArcSummary,
  ChapterSummaryBlock,
  WorkSummary,
  WorkSummaryHeader,
} from '../types/summary';
import { resolveChapterWordRange } from './chapterVolume';
import { countCompletedChapters } from './chapterProgress';

/**
 * Минимум глав в арке: одиночная короткая глава не должна давать «пустую» арку.
 * Исключение — книга, где саммари есть только у одной главы: тогда сворачивать
 * нечего и глава остаётся в хвосте.
 */
export const MIN_ARC_CHAPTERS = 2;

/** Сколько глав в книге уже имеют саммари. */
function summarizedChapterCount(book: Book | null | undefined): number {
  return (book?.chapters || []).filter(ch => (ch.summary || '').trim().length > 0).length;
}

/** Есть ли в книге хоть одно саммари главы (иначе собирать нечего). */
export function hasChapterSummaries(book: Book | null | undefined): boolean {
  return summarizedChapterCount(book) > 0;
}

/** Слово-объём одной главы книги — порог свёртки саммари глав в арку. */
export function arcThresholdWords(book: Book | null | undefined): number {
  return resolveChapterWordRange(book).max;
}

/** Слова в произвольном тексте (локальная копия: модуль не зависит от сторов). */
function countWords(text: string): number {
  if (!text || !text.trim()) return 0;
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Фактический объём главы: сохранённый `wordCount`, иначе — по тексту. */
function chapterWords(chapter: Chapter): number {
  if (typeof chapter.wordCount === 'number' && chapter.wordCount > 0) return chapter.wordCount;
  return countWords(chapter.content || '');
}

interface SummarizedChapter {
  number: number;
  title: string;
  summary: string;
  words: number;
}

/** Главы с непустым саммари — в порядке номеров глав. */
function summarizedChapters(book: Book | null | undefined): SummarizedChapter[] {
  return [...(book?.chapters || [])]
    .sort((a, b) => (a.number || 0) - (b.number || 0))
    .map(chapter => ({
      number: chapter.number,
      title: chapter.title || `Глава ${chapter.number}`,
      summary: chapter.summaryStale ? '' : (chapter.summary || '').trim(),
      words: chapterWords(chapter),
    }))
    .filter(chapter => chapter.summary.length > 0);
}

/** Строка главы внутри сводки арки. */
function chapterLine(chapter: SummarizedChapter): string {
  return `Глава ${chapter.number}. ${chapter.summary}`;
}

function arcText(chapters: SummarizedChapter[]): string {
  return chapters.map(chapterLine).join('\n');
}

/**
 * Свёртка саммари глав в арки по объёму.
 *
 * Идём по главам по порядку и закрываем арку, когда накопленный объём достиг
 * порога и в неё вошло хотя бы `MIN_ARC_CHAPTERS` глав. Остаток становится
 * «хвостом» — его саммари попадают в тело, но не в арки.
 */
export function buildArcSummaries(book: Book | null | undefined): {
  arcs: ArcSummary[];
  tail: ChapterSummaryBlock[];
} {
  const chapters = summarizedChapters(book);
  const threshold = arcThresholdWords(book);

  const arcs: ArcSummary[] = [];
  let buffer: SummarizedChapter[] = [];
  let words = 0;

  const flush = () => {
    if (buffer.length === 0) return;
    arcs.push({
      fromChapter: buffer[0].number,
      toChapter: buffer[buffer.length - 1].number,
      chapterCount: buffer.length,
      wordCount: words,
      text: arcText(buffer),
    });
    buffer = [];
    words = 0;
  };

  for (const chapter of chapters) {
    buffer.push(chapter);
    words += chapter.words;
    if (words >= threshold && buffer.length >= MIN_ARC_CHAPTERS) flush();
  }

  const tail: ChapterSummaryBlock[] = buffer.map(chapter => ({
    number: chapter.number,
    title: chapter.title,
    text: chapter.summary,
  }));

  return { arcs, tail };
}

/** Шапка саммари: детерминированный каркас из данных книги. */
export function buildWorkSummaryHeader(book: Book): WorkSummaryHeader {
  const selectedGenres = (book.styleConfig?.selectedGenres || []).filter(genre => !!genre);
  const genres = selectedGenres.length > 0 ? selectedGenres : book.genre ? [book.genre] : [];

  const authors = (book.styleConfig?.selectedAuthors || []).map(author => ({
    name: author.authorName,
  }));

  const tone = (book.styleConfig?.customToneInstructions || '').trim();
  const styleSample = firstStyleSample(book.styleConfig);
  const audience = book.targetAudience?.age
    ? TARGET_AUDIENCE_AGE_LABELS[book.targetAudience.age]
    : undefined;
  const audienceExpectation = (book.targetAudience?.readerExpectation || '').trim() || undefined;

  const chapters = book.chapters || [];
  return {
    title: book.title,
    genres,
    ...(audience ? { audience } : {}),
    ...(audienceExpectation ? { audienceExpectation } : {}),
    authors,
    ...(tone ? { tone } : {}),
    ...(styleSample ? { styleSample } : {}),
    chapterCount: chapters.length,
    writtenChapters: chapters.filter(ch => (ch.content || '').trim().length > 0).length,
    completedChapters: countCompletedChapters(book),
    totalWords: chapters.reduce((sum, ch) => sum + chapterWords(ch), 0),
    status: book.completedAt ? 'completed' : 'draft',
    ...(book.completedAt ? { completedAt: book.completedAt } : {}),
  };
}

/** Первый непустой пользовательский образец стиля (5–15 строк по договорённости). */
function firstStyleSample(
  styleConfig: BookStyleConfig | undefined
): { author: string; text: string } | undefined {
  const quotes = styleConfig?.userQuotes;
  if (!quotes) return undefined;
  for (const [author, text] of Object.entries(quotes)) {
    if (text && text.trim()) return { author, text: text.trim() };
  }
  return undefined;
}

/** Заголовок блока арки: «Арка 1 · Главы 3–5». */
export function arcTitle(arc: ArcSummary, index: number): string {
  const span =
    arc.fromChapter === arc.toChapter
      ? `Глава ${arc.fromChapter}`
      : `Главы ${arc.fromChapter}–${arc.toChapter}`;
  return `Арка ${index + 1} · ${span}`;
}

/** Заголовок блока «хвоста»: «Не свёрнутые главы · Главы 7–9». */
export function tailTitle(tail: ChapterSummaryBlock[]): string {
  if (tail.length === 0) return '';
  const from = tail[0].number;
  const to = tail[tail.length - 1].number;
  return from === to ? `Глава ${from}` : `Главы ${from}–${to}`;
}

/** Тело саммари: арки + хвост единым текстом (для копирования и ИИ-полировки). */
function assembleSummaryBody(
  arcs: ArcSummary[],
  tail: ChapterSummaryBlock[]
): string {
  const parts: string[] = [];

  arcs.forEach((arc, index) => {
    parts.push(`${arcTitle(arc, index).toUpperCase()}\n${arc.text}`);
  });

  if (tail.length > 0) {
    parts.push(
      `НЕ СВЁРНУТЫЕ ГЛАВЫ · ${tailTitle(tail).toUpperCase()}\n${tail
        .map(block => `Глава ${block.number}. ${block.text}`)
        .join('\n')}`
    );
  }

  return parts.join('\n\n');
}

/**
 * Детерминированный драфт саммари произведения. Всегда возвращает результат:
 * у книги без саммари глав тело пустое, а шапка заполнена по данным книги.
 */
export function buildWorkSummaryDraft(book: Book): WorkSummary {
  const { arcs, tail } = buildArcSummaries(book);
  return {
    header: buildWorkSummaryHeader(book),
    arcs,
    tail,
    body: assembleSummaryBody(arcs, tail),
    updatedAt: Date.now(),
  };
}

/**
 * Саммари для показа в диалоге: детерминированный каркас + сохранённые
 * ИИ-надстройки. Тело ИИ (`ai: true`) переживает переоткрытие диалога, а
 * черновое тело всегда пересобирается — оно не должно устаревать.
 */
export function resolveStoredSummary(book: Book): WorkSummary {
  const draft = buildWorkSummaryDraft(book);
  const stored = book.summaries;
  if (!stored) return draft;

  const styleNotes = (stored.styleNotes || '').trim();
  if (stored.ai && stored.body.trim()) {
    return {
      ...draft,
      body: stored.body,
      ...(styleNotes ? { styleNotes } : {}),
      ai: true,
    };
  }
  return { ...draft, ...(styleNotes ? { styleNotes } : {}) };
}

/** Текст саммари для копирования: шапка + тело + заметки о стилистике. */
export function formatWorkSummary(summary: WorkSummary): string {
  const { header } = summary;
  const lines: string[] = ['САММАРИ ПРОИЗВЕДЕНИЯ', `«${header.title}»`];

  if (header.genres.length > 0) lines.push(`Жанры: ${header.genres.join(', ')}`);
  if (header.audience) {
    lines.push(
      `Целевая аудитория: ${header.audience}${header.audienceExpectation ? ` — ${header.audienceExpectation}` : ''}`
    );
  }
  if (header.authors.length > 0) {
    lines.push(`Манера: ${header.authors.map(a => `«${a.name}»`).join(', ')}`);
  }
  if (header.tone) lines.push(`Тон: ${header.tone}`);
  if (header.styleSample) {
    lines.push(`Образец стиля (${header.styleSample.author}): ${header.styleSample.text}`);
  }

  lines.push(
    `Объём: глав ${header.chapterCount} (написано ${header.writtenChapters}, готово ${header.completedChapters}), слов ${header.totalWords}`
  );
  lines.push(`Статус: ${header.status === 'completed' ? 'произведение завершено' : 'черновик'}`);

  const parts = [lines.join('\n')];
  if (summary.body.trim()) parts.push(summary.body.trim());
  if (summary.styleNotes?.trim()) {
    parts.push(`ЗАМЕТКИ О СТИЛИСТИКЕ\n${summary.styleNotes.trim()}`);
  }

  return parts.join('\n\n---\n\n');
}

/* ------------------------------------------------------------------ */
/* Продолжение цикла: сид новой книги                                  */
/* ------------------------------------------------------------------ */

export interface ContinuationOptions {
  /** Название новой книги (по умолчанию — «<название> — продолжение»). */
  title?: string;
  kind?: BookKind;
  /** Целевое число глав новой книги. */
  targetChapterCount?: number;
  channel?: GenerationChannel;
  /** Текст саммари, который становится синопсисом новой книги. */
  summary?: string;
}

/** Готовые поля новой книги продолжения (Lineage + скопированный стиль). */
interface ContinuationSeed {
  title: string;
  genre: string;
  synopsis: string;
  kind: BookKind;
  seriesId: string;
  continuedFrom: { bookId: string; title: string };
  styleConfig?: BookStyleConfig;
  targetAudience?: TargetAudience;
  generationConfig?: BookGenerationConfig;
}

const MIN_TARGET_CHAPTERS = 1;
const MAX_TARGET_CHAPTERS = 200;

/** Шаги генерации по умолчанию, если у источника их нет (как в мастере настройки). */
const DEFAULT_CONTINUATION_STEPS: GenerationStepId[] = ['plan', 'text', 'critique', 'revision', 'world'];

function normalizeTargetChapterCount(value: unknown, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(MAX_TARGET_CHAPTERS, Math.max(MIN_TARGET_CHAPTERS, n));
}

/**
 * Сид книги-продолжения: название, жанр и стиль копируются у источника,
 * синопсис заполняется саммари произведения, провенанс выставляется в
 * `continuedFrom`/`seriesId` (у первого тома цикл начинается с его id).
 */
export function buildContinuationSeed(
  source: Book,
  options: ContinuationOptions = {}
): ContinuationSeed {
  const title = (options.title || '').trim() || `${source.title} — продолжение`;
  const synopsis = (options.summary || '').trim() || formatWorkSummary(resolveStoredSummary(source));

  const sourceConfig = source.generationConfig;
  const targetChapterCount = normalizeTargetChapterCount(
    options.targetChapterCount,
    sourceConfig?.targetChapterCount || 10
  );
  const channel: GenerationChannel = options.channel ?? sourceConfig?.channel ?? 'pipeline';

  const generationConfig: BookGenerationConfig = {
    ...(sourceConfig || {}),
    steps: [...DEFAULT_CONTINUATION_STEPS],
    targetChapterCount,
    pauseBetweenChapters: sourceConfig?.pauseBetweenChapters ?? false,
    channel,
  };

  return {
    title,
    genre: source.genre,
    synopsis,
    kind: options.kind ?? source.kind ?? 'book',
    seriesId: source.seriesId || source.id,
    continuedFrom: { bookId: source.id, title: source.title },
    ...(source.styleConfig ? { styleConfig: source.styleConfig } : {}),
    ...(source.targetAudience ? { targetAudience: source.targetAudience } : {}),
    generationConfig,
  };
}
