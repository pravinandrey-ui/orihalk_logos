/**
 * Типы иерархического саммари произведения.
 *
 * Два уровня: «арки» (наборы глав, свёрнутые по объёму) и полное саммари
 * (шапка-каркас + тело арок + опциональные ИИ-заметки о стилистике). Модуль
 * зависит только от типов книги — это чистый слой данных, который используют и
 * `utils/bookSummary.ts`, и UI-диалоги, и мета-агент саммаризатора.
 */

/** Сводка одной арки: подряд идущие главы с саммари. */
export interface ArcSummary {
  /** Номер первой главы арки. */
  fromChapter: number;
  /** Номер последней главы арки. */
  toChapter: number;
  /** Сколько глав вошло в арку. */
  chapterCount: number;
  /** Суммарный объём текста глав арки в словах. */
  wordCount: number;
  /** Сводка арки: саммари глав по порядку. */
  text: string;
}

/** Глава с саммари, не свёрнутая в арку («хвост» произведения). */
export interface ChapterSummaryBlock {
  number: number;
  title: string;
  text: string;
}

/** Манера-ориентир в шапке саммари: у книги она одна, веса влияния нет. */
interface WorkSummaryAuthorRef {
  name: string;
}

/** Детерминированный каркас шапки саммари (собирается из данных книги). */
export interface WorkSummaryHeader {
  title: string;
  genres: string[];
  /** Возрастная категория из целевой аудитории книги. */
  audience?: string;
  /** Что читатель ждёт от книги. */
  audienceExpectation?: string;
  authors: WorkSummaryAuthorRef[];
  /** Тон/стилевые указания автора книги. */
  tone?: string;
  /** Образец стиля: пользовательская цитата выбранного автора. */
  styleSample?: { author: string; text: string };
  chapterCount: number;
  /** Глав с написанным текстом. */
  writtenChapters: number;
  /**
   * Глав, пройденных целиком (текст + все этапы прогона, `utils/chapterProgress`).
   * Отдельное поле, потому что «текст есть» и «глава готова» — разные факты.
   */
  completedChapters: number;
  totalWords: number;
  status: 'draft' | 'completed';
  completedAt?: number;
}

/** Полное саммари произведения: шапка + арки/хвост + ИИ-надстройка. */
export interface WorkSummary {
  header: WorkSummaryHeader;
  arcs: ArcSummary[];
  /** Главы с саммари, не свёрнутые в арки. */
  tail: ChapterSummaryBlock[];
  /** Тело саммари: детерминированная сборка арок и хвоста (или ИИ-версия). */
  body: string;
  /** Заметки о стилистике — аддитивное ИИ-дополнение. */
  styleNotes?: string;
  /** Тело полировано ИИ (а не собрано детерминированно). */
  ai?: boolean;
  updatedAt: number;
}

/**
 * Саммари, сохраняемое в книге. Хранится только то, что нельзя пересчитать:
 * текст (в т.ч. ИИ-версия) и заметки о стилистике; шапка всегда собирается из
 * данных книги заново, поэтому не устаревает.
 */
export interface BookSummaries {
  body: string;
  arcs: ArcSummary[];
  tail: ChapterSummaryBlock[];
  styleNotes?: string;
  ai?: boolean;
  updatedAt: number;
}

/** Сохранённое саммари произведения. */
export function toBookSummaries(summary: WorkSummary): BookSummaries {
  return {
    body: summary.body,
    arcs: summary.arcs,
    tail: summary.tail,
    ...(summary.styleNotes ? { styleNotes: summary.styleNotes } : {}),
    ...(summary.ai ? { ai: true } : {}),
    updatedAt: summary.updatedAt,
  };
}
