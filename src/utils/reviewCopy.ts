import type { Book, Chapter } from '../types/book';
import type { ReviewComment } from '../types/reviewComment';
import { diffWords } from './textDiff';
import { anchorReviewComment } from './reviewComments';
import { hasValidChapters } from './bookJsonTransfer';

export const REVIEW_COPY_FORMAT = 'orihalc-review-copy';
export const REVIEW_COPY_VERSION = 1;

/** Откуда пришла рецензионная копия: по базе автор находит свою книгу. */
export interface ReviewOrigin {
  baseBookId: string;
  baseTitle: string;
  exportedAt: number;
}

/** Пакет обмена с рецензентом/редактором. */
export interface ReviewCopyPackage {
  format: typeof REVIEW_COPY_FORMAT;
  version: typeof REVIEW_COPY_VERSION;
  baseBookId: string;
  baseTitle: string;
  exportedAt: number;
  includeBible: boolean;
  book: Book;
}

export interface ReviewCopyOptions {
  /** Какие главы отдать рецензенту; пусто — все. */
  chapterIds?: string[];
  includeBible?: boolean;
}

/** Максимальный размер JSON рецензионной копии до разбора. */
export const MAX_REVIEW_COPY_CHARS = 64 * 1024 * 1024;

function cloneChapterForReview(chapter: Chapter): Chapter {
  // Заметки автора — личный слой, а не рукопись: рецензенту уходит только
  // текст и эпиграф; его собственные замечания вернутся при слиянии.
  return {
    id: chapter.id,
    number: chapter.number,
    title: chapter.title,
    plan: '',
    content: chapter.content ?? '',
    contentHistory: [],
    entitiesChanged: [],
    wordCount: chapter.wordCount ?? 0,
    ...(chapter.epigraph ? { epigraph: { ...chapter.epigraph } } : {}),
  };
}

function cloneBookForReview(book: Book, chapterIds?: string[]): Book {
  const wanted = chapterIds && chapterIds.length > 0 ? new Set(chapterIds) : null;
  const chapters = (wanted ? book.chapters.filter(chapter => wanted.has(chapter.id)) : book.chapters)
    .map(cloneChapterForReview);
  return JSON.parse(
    JSON.stringify({
      id: book.id,
      schemaVersion: book.schemaVersion,
      title: book.title,
      genre: book.genre,
      synopsis: book.synopsis,
      ...(book.kind ? { kind: book.kind } : {}),
      ...(book.form ? { form: book.form } : {}),
      entities: { characters: [], locations: [], items: [], plotLines: [] },
      chapters,
      createdAt: book.createdAt,
      updatedAt: book.updatedAt,
    })
  ) as Book;
}

/** Собрать рецензионную копию для другого человека (или вернуть свою же после правок). */
export function createReviewCopyPackage(
  book: Book,
  options: ReviewCopyOptions = {}
): ReviewCopyPackage {
  const baseBookId = book.reviewOrigin?.baseBookId ?? book.id;
  const baseTitle = book.reviewOrigin?.baseTitle ?? book.title;
  const includeBible = options.includeBible ?? true;
  const copy = cloneBookForReview(book, options.chapterIds);
  if (includeBible) {
    copy.entities = JSON.parse(JSON.stringify(book.entities)) as Book['entities'];
    if (book.timeline) copy.timeline = JSON.parse(JSON.stringify(book.timeline));
    if (book.terms) copy.terms = JSON.parse(JSON.stringify(book.terms));
  }
  return {
    format: REVIEW_COPY_FORMAT,
    version: REVIEW_COPY_VERSION,
    baseBookId,
    baseTitle,
    exportedAt: Date.now(),
    includeBible,
    book: copy,
  };
}

export function serializeReviewCopy(pkg: ReviewCopyPackage): string {
  return JSON.stringify(pkg, null, 2);
}

/** Прочитать пакет рецензионной копии; `null` — это не наш пакет. */
export function parseReviewCopyPackage(json: string): ReviewCopyPackage | null {
  if (typeof json !== 'string' || json.length > MAX_REVIEW_COPY_CHARS) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<ReviewCopyPackage>;
  if (value.format !== REVIEW_COPY_FORMAT || value.version !== REVIEW_COPY_VERSION) return null;
  if (typeof value.baseBookId !== 'string' || typeof value.baseTitle !== 'string') return null;
  const book = value.book as Partial<Book> | undefined;
  if (!book || typeof book !== 'object' || typeof book.id !== 'string' || typeof book.title !== 'string') {
    return null;
  }
  if (!hasValidChapters(book.chapters)) return null;
  const entities = book.entities as Record<string, unknown> | undefined;
  if (
    !entities ||
    typeof entities !== 'object' ||
    !Array.isArray(entities.characters) ||
    !Array.isArray(entities.locations) ||
    !Array.isArray(entities.items) ||
    !Array.isArray(entities.plotLines)
  ) {
    return null;
  }
  return {
    format: REVIEW_COPY_FORMAT,
    version: REVIEW_COPY_VERSION,
    baseBookId: value.baseBookId,
    baseTitle: value.baseTitle,
    exportedAt: typeof value.exportedAt === 'number' ? value.exportedAt : Date.now(),
    includeBible: value.includeBible === true,
    book: book as Book,
  };
}

/** Копия для рецензента: новый id, пометка происхождения, без черновика мастера. */
export function prepareReviewerCopy(
  pkg: ReviewCopyPackage,
  newId: string,
  now = Date.now()
): Book {
  return {
    ...pkg.book,
    id: newId,
    title: `${pkg.book.title} — рецензия`,
    createdAt: now,
    updatedAt: now,
    wizardDraft: undefined,
    reviewOrigin: {
      baseBookId: pkg.baseBookId,
      baseTitle: pkg.baseTitle,
      exportedAt: pkg.exportedAt,
    },
  };
}

/** Фрагмент сравнения: одинаковый кусок или изменение «было → стало». */
export interface ReviewDiffHunk {
  id: number;
  changed: boolean;
  before: string;
  after: string;
}

/**
 * Пословное сравнение двух версий главы, свёрнутое в блоки «было / стало».
 * Одинаковые куски остаются фоном, изменения можно принять по одному.
 */
export function reviewDiffHunks(current: string, incoming: string): ReviewDiffHunk[] {
  const tokens = diffWords(current, incoming);
  const hunks: ReviewDiffHunk[] = [];
  let id = 0;
  let buffer: { before: string; after: string } | null = null;
  const flush = () => {
    if (!buffer) return;
    hunks.push({ id: id++, changed: true, before: buffer.before, after: buffer.after });
    buffer = null;
  };
  for (const token of tokens) {
    if (token.type === 'equal') {
      flush();
      const last = hunks[hunks.length - 1];
      if (last && !last.changed) last.after += token.text;
      else hunks.push({ id: id++, changed: false, before: token.text, after: token.text });
      continue;
    }
    if (!buffer) buffer = { before: '', after: '' };
    if (token.type === 'del') buffer.before += token.text;
    else buffer.after += token.text;
  }
  flush();
  // Для одинаковых кусков `before` и `after` совпадают; потребителю важен `after`.
  for (const hunk of hunks) if (!hunk.changed) hunk.before = hunk.after;
  return hunks;
}

/** Собрать текст, приняв только отмеченные изменения (`accepted` — id блоков). */
export function applyReviewHunks(
  hunks: ReviewDiffHunk[],
  accepted: ReadonlySet<number>
): string {
  return hunks
    .map(hunk => (!hunk.changed || accepted.has(hunk.id) ? hunk.after : hunk.before))
    .join('');
}

/** Новые комментарии рецензента до привязки к текущему тексту главы. */
export function incomingReviewComments(
  current: Chapter,
  incoming: Chapter
): ReviewComment[] {
  const existing = current.reviewComments ?? [];
  const ids = new Set(existing.map(comment => comment.id));
  const keys = new Set(existing.map(comment => `${comment.quote}\u0000${comment.text}`));
  return (incoming.reviewComments ?? []).filter(
    comment => !ids.has(comment.id) && !keys.has(`${comment.quote}\u0000${comment.text}`)
  );
}

/** Комментарии рецензента, которых ещё нет у автора (по id или тексту+цитате). */
export function newReviewComments(
  current: Chapter,
  incoming: Chapter
): ReviewComment[] {
  return incomingReviewComments(current, incoming).map(comment =>
    anchorReviewComment(current.content || '', {
      quote: comment.quote,
      text: comment.text,
      severity: comment.severity,
      source: comment.source,
      suggestion: comment.suggestion,
    })
  );
}
