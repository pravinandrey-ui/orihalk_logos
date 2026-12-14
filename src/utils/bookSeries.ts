/**
 * Серия книг из одного произведения.
 *
 * Слой решает три задачи и ничего не знает о хранилище:
 *  1. разбирает план серии из ответа модели (JSON, тот же дух, что у «Архитектора
 *     книги», но с томами);
 *  2. собирает чистые документы `Book` для каждого тома — с провенансом
 *     `seriesId`/`continuedFrom`, общей Библией, стилем и каноном источника;
 *  3. считает, что получится по объёму, чтобы автор видел авторские листы до
 *     создания книг.
 *
 * Оригинал здесь не мутируется. Привязка источника к серии — отдельная чистая
 * функция `withSeriesMembership`, которую применяет стор одной записью.
 */
import type { Book, Chapter, ChapterWordRange } from '../types/book';
import { stampBookSchema } from '../data/bookSchema';
import { generateId } from './ids';
import { normalizeChapterTitle } from './chapterTitle';
import { suggestedPromptSetId } from '../data/workTypes';

export const SERIES_VOLUMES_MIN = 2;
export const SERIES_VOLUMES_MAX = 8;
export const SERIES_CHAPTERS_MIN = 1;
export const SERIES_CHAPTERS_MAX = 120;

/** Один авторский лист — 40 000 знаков с пробелами (издательская норма). */
export const AUTHOR_SHEET_CHARS = 40_000;

export interface SeriesChapterPlan {
  title: string;
  plan: string;
}

export interface SeriesVolumePlan {
  title: string;
  synopsis: string;
  /** Жанр тома; нет — берётся жанр серии или источника. */
  genre?: string;
  chapters: SeriesChapterPlan[];
}

export interface SeriesPlan {
  /** Название цикла; в документы книг не пишется, нужно диалогу и отчёту. */
  seriesTitle: string;
  /** Жанр серии: источник мог определиться неверно при импорте. */
  genre?: string;
  volumes: SeriesVolumePlan[];
  /** Штампы и приёмы, запрещённые во всей серии (уходят в `styleAvoid` томов). */
  styleAvoid?: string[];
  /** Дисклеймер первой страницы: «все совпадения случайны» и т.п. */
  disclaimer?: string;
}

export interface SeriesVolumeOptions {
  /** Целевой объём одного тома в авторских листах. */
  authorSheetsPerVolume?: number;
  /** Ориентир слов на главу: из него считается `chapterWordRange`. */
  wordsPerChapter?: number;
  /** Фиксированное «сейчас» для тестов и воспроизводимых прогонов. */
  now?: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

function extractJsonObject(text: string): string {
  const cleaned = (text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  // Корень-массив тоже валиден: иначе первый `{` внутри тома обрезал бы список.
  if (cleaned.startsWith('[')) return cleaned;
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  return start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
}

function parseChapter(value: unknown): SeriesChapterPlan | null {
  if (typeof value === 'string') {
    const plan = value.trim();
    return plan ? { title: '', plan } : null;
  }
  const record = asRecord(value);
  if (!record) return null;
  const title = asString(record.title);
  const plan = asString(record.plan) || asString(record.summary) || asString(record.description);
  return title || plan ? { title, plan } : null;
}

function parseVolume(value: unknown, index: number): SeriesVolumePlan | null {
  const record = asRecord(value);
  if (!record) return null;
  const rawChapters = Array.isArray(record.chapters) ? record.chapters : [];
  const chapters = rawChapters
    .map(parseChapter)
    .filter((chapter): chapter is SeriesChapterPlan => chapter !== null)
    .slice(0, SERIES_CHAPTERS_MAX)
    .map((chapter, chapterIndex) => ({
      title: normalizeChapterTitle(chapter.title, `Глава ${chapterIndex + 1}`),
      plan: chapter.plan,
    }));
  if (chapters.length === 0) return null;
  return {
    title: asString(record.title) || `Том ${index + 1}`,
    synopsis: asString(record.synopsis),
    ...(asString(record.genre) ? { genre: asString(record.genre) } : {}),
    chapters,
  };
}

/**
 * Разбор плана серии: JSON `{seriesTitle, volumes:[…]}` или просто массив томов.
 *
 * Возвращает `null`, если структура не сложилась: пустой план нельзя показывать
 * как «готово», иначе автор создаст книги без планов.
 */
export function parseSeriesPlan(text: string, fallbackTitle = ''): SeriesPlan | null {
  if (!(text || '').trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonObject(text));
  } catch {
    return null;
  }
  const record = asRecord(parsed);
  const rawVolumes = Array.isArray(parsed)
    ? parsed
    : Array.isArray(record?.volumes)
      ? record.volumes
      : Array.isArray(record?.books)
        ? record.books
        : [];
  if (rawVolumes.length === 0) return null;
  const volumes = rawVolumes
    .map(parseVolume)
    .filter((volume): volume is SeriesVolumePlan => volume !== null)
    .slice(0, SERIES_VOLUMES_MAX);
  if (volumes.length < SERIES_VOLUMES_MIN) return null;
  const styleAvoid = (Array.isArray(record?.styleAvoid) ? record?.styleAvoid ?? [] : [])
    .map(asString)
    .filter(Boolean)
    .slice(0, 20);
  const disclaimer = asString(record?.disclaimer);
  return {
    seriesTitle: asString(record?.seriesTitle) || asString(record?.title) || fallbackTitle,
    ...(asString(record?.genre) ? { genre: asString(record?.genre) } : {}),
    volumes,
    ...(styleAvoid.length > 0 ? { styleAvoid } : {}),
    ...(disclaimer ? { disclaimer } : {}),
  };
}

/**
 * Сжатый вход для промпта: саммари книги и глав, если они уже посчитаны.
 *
 * Без саммари остаётся синопсис: режим не требует отдельного платного прохода,
 * но и не притворяется, что модель прочитала 300 тысяч знаков.
 */
export function buildSeriesSourceDigest(book: Book): string {
  const parts: string[] = [];
  if (book.summaries?.body.trim()) parts.push(book.summaries.body.trim());
  for (const arc of book.summaries?.arcs ?? []) {
    const text = arc.text?.trim();
    if (text) parts.push(`Главы ${arc.fromChapter}–${arc.toChapter}: ${text}`);
  }
  for (const tail of book.summaries?.tail ?? []) {
    const text = tail.text?.trim();
    if (text) parts.push(`${tail.title}: ${text}`);
  }
  for (const chapter of book.chapters) {
    const text = chapter.summary?.trim();
    if (text) parts.push(`${chapter.title}: ${text}`);
  }
  return parts.join('\n');
}

/**
 * Промпт «превратить книгу в серию». Один и тот же текст для API и внешнего чата:
 * второй канал — не деградация, а тот же разбор JSON.
 */
export function buildSeriesPlanPrompt(
  book: Book,
  options: {
    volumes: number;
    chaptersPerVolume: number;
    authorSheetsPerVolume?: number;
    sourceDigest?: string;
  }
): string {
  const volumes = clamp(options.volumes, SERIES_VOLUMES_MIN, SERIES_VOLUMES_MAX);
  const chapters = clamp(
    options.chaptersPerVolume,
    SERIES_CHAPTERS_MIN,
    SERIES_CHAPTERS_MAX
  );
  const sheets = options.authorSheetsPerVolume ?? 15;
  const digest = (options.sourceDigest || '').trim();
  return `[ПРЕВРАТИТЬ КНИГУ В СЕРИЮ]
Исходная книга: «${book.title}»
Жанр: ${book.genre || 'не задан'}
Синопсис: ${book.synopsis || 'не задан'}

Задача: разложить этот замысел на ${volumes} самостоятельные книги цикла. Каждый том — законченная история с собственной аркой, но общий мир, персонажи и сквозные линии продолжаются. Ориентир объёма: ${sheets} авторских листов на том (около ${chapters} глав по 2 000–2 600 слов).
${digest ? `\n[РАЗБОР ИСХОДНОГО ТЕКСТА]\n${digest}\n` : ''}
Требования:
- Не пересказывай исходник по главам: пересобери конфликт, углубь персонажей и добавь 3–5 новых сюжетных линий на цикл.
- Убери ИИ-клише: абстрактную сенсорику («запах усталости»), триады «смесью A, B и C», двойные усилители, финалы-клише.
- У каждого тома: название, синопсис на 4–6 предложений, ${chapters} глав.
- У каждой главы: название из 3–7 слов и план на 100–180 слов: цель сцены, препятствие, поворот, решение, цена и что меняется к концу.
- Сквозные линии должны закрываться в назначенных главах, а не «когда-нибудь».
- Не делай финал каждого тома одинаковым: у тома свой тип развязки.

Верни строго один JSON-объект без markdown и комментариев:
{
  "seriesTitle": "название цикла",
  "genre": "жанр серии",
  "disclaimer": "Все персонажи и совпадения случайны…",
  "volumes": [
    {
      "title": "название тома",
      "synopsis": "синопсис тома",
      "chapters": [
        { "title": "название главы", "plan": "план главы" }
      ]
    }
  ],
  "styleAvoid": ["штамп или приём, которого в серии быть не должно"]
}`;
}

function volumeWordRange(wordsPerChapter: number): ChapterWordRange {
  const min = clamp(Math.round(wordsPerChapter * 0.85), 400, 8_000);
  const max = clamp(Math.round(wordsPerChapter * 1.15), min + 100, 9_000);
  return { min, max };
}

/** Копия источника с привязкой к серии. Контент и главы не меняются. */
export function withSeriesMembership(source: Book, seriesId: string): Book {
  if (source.seriesId === seriesId) return source;
  return { ...source, seriesId, updatedAt: Date.now() };
}

/**
 * Документы томов серии.
 *
 * Копируется то, что делает серию одной серией: жанр, стиль, канон, словарь,
 * аудитория, пайплайн и набор промптов. Не копируются: текст, бриф исходной
 * книги, саммари, обложка, история, завершённость и протухший план финала.
 * Библия персонажей/локаций/предметов переносится, сюжетные линии — нет: у нового
 * тома своя доска линий, иначе он стартует с закрытыми линиями источника.
 */
export function buildSeriesVolumes(
  source: Book,
  plan: SeriesPlan,
  options: SeriesVolumeOptions = {}
): Book[] {
  const now = options.now ?? Date.now();
  const seriesId = source.seriesId || source.id;
  const chaptersPerVolume = plan.volumes[0]?.chapters.length ?? 1;
  const sheets = options.authorSheetsPerVolume ?? 15;
  const wordsPerChapter =
    options.wordsPerChapter ??
    Math.round((sheets * AUTHOR_SHEET_CHARS) / 6 / Math.max(1, chaptersPerVolume));
  const wordRange = volumeWordRange(wordsPerChapter);
  const baseEntities = {
    characters: structuredClone(source.entities.characters),
    locations: structuredClone(source.entities.locations),
    items: structuredClone(source.entities.items),
    plotLines: [],
  };

  const created: Book[] = [];
  plan.volumes.forEach((volume, index) => {
    const disclaimer = plan.disclaimer?.trim();
    const chapters: Chapter[] = volume.chapters.map((item, chapterIndex) => ({
      id: generateId(),
      number: chapterIndex + 1,
      title: normalizeChapterTitle(item.title, `Глава ${chapterIndex + 1}`),
      plan: item.plan.trim(),
      content: '',
      ...(chapterIndex === 0 && disclaimer
        ? { epigraph: { text: disclaimer, source: 'От автора' } }
        : {}),
      entitiesChanged: [],
      contentHistory: [],
      wordCount: 0,
    }));
    const createdAt = now + index;
    const previous = index === 0 ? source : created[index - 1];
    const title = volume.title.trim() || `${source.title}. Том ${index + 1}`;
    const genre = volume.genre || plan.genre || source.genre;
    // Жанр серии важнее жанра импортированного источника: у загруженной книги
    // он часто определён эвристикой неверно, а вместе с ним наследовался и
    // чужой набор промптов.
    const promptSetId =
      plan.genre || volume.genre
        ? suggestedPromptSetId({ genre, kind: 'book' }) ?? source.promptSetId
        : source.promptSetId;
    created.push(stampBookSchema({
      id: generateId(),
      title,
      genre,
      synopsis: volume.synopsis.trim(),
      kind: 'book',
      entities: structuredClone(baseEntities),
      chapters,
      createdAt,
      updatedAt: createdAt,
      bibleUpdatedAt: createdAt,
      ...(source.styleConfig || plan.styleAvoid?.length
        ? {
            styleConfig: {
              ...(source.styleConfig
                ? structuredClone(source.styleConfig)
                : { selectedGenres: [], selectedAuthors: [] }),
              ...(plan.genre || volume.genre
                ? { selectedGenres: [genre] }
                : {}),
              styleAvoid: Array.from(
                new Set([...(source.styleConfig?.styleAvoid ?? []), ...(plan.styleAvoid ?? [])])
              ).slice(0, 20),
            },
          }
        : {}),
      ...(source.targetAudience
        ? { targetAudience: structuredClone(source.targetAudience) }
        : {}),
      ...(source.canon ? { canon: structuredClone(source.canon) } : {}),
      ...(source.terms ? { terms: structuredClone(source.terms) } : {}),
      ...(promptSetId ? { promptSetId } : {}),
      ...(source.humanizationLevel ? { humanizationLevel: source.humanizationLevel } : {}),
      ...(source.pipeline ? { pipeline: structuredClone(source.pipeline) } : {}),
      ...(source.finaleConfig
        ? {
            finaleConfig: {
              ...source.finaleConfig,
              lastPlan: undefined,
              earlyPlanDone: undefined,
            },
          }
        : {}),
      seriesId,
      continuedFrom: { bookId: previous.id, title: previous.title },
      generationConfig: {
        ...(source.generationConfig ?? {}),
        steps: ['plan', 'text', 'world'],
        targetChapterCount: chapters.length,
        pauseBetweenChapters: false,
        channel: 'pipeline',
        chapterWordRange: wordRange,
      },
    }));
  });
  return created;
}

export interface SeriesPlanStats {
  volumes: number;
  chapters: number;
  /** Оценка знаков: план задаёт число глав, а не фактический текст. */
  estimatedChars: number;
  authorSheets: number;
}

/** Оценка объёма плана для превью: 6 знаков на слово — та же оценка, что в промпте. */
export function seriesPlanStats(plan: SeriesPlan): SeriesPlanStats {
  const chapters = plan.volumes.reduce((sum, volume) => sum + volume.chapters.length, 0);
  const estimatedChars = plan.volumes.reduce(
    (sum, volume) => sum + volume.chapters.length * 2_300 * 6,
    0
  );
  return {
    volumes: plan.volumes.length,
    chapters,
    estimatedChars,
    authorSheets: Math.round((estimatedChars / AUTHOR_SHEET_CHARS) * 10) / 10,
  };
}
