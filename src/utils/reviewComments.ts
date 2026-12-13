/**
 * Якорные комментарии: постановка на цитату и пересчёт после правок.
 *
 * Инвариант: комментарий привязан к **цитате**, а не к числу. Если правка выше
 * сдвинула текст, диапазон пересчитывается; если цитата исчезла, комментарий
 * остаётся, но помечается `orphaned` — терять замечание из-за правки нельзя.
 */
import type {
  ReviewComment,
  ReviewCommentSeverity,
  ReviewCommentSource,
} from '../types/reviewComment';

export const MAX_COMMENT_QUOTE = 400;

export interface NewReviewComment {
  quote: string;
  text: string;
  suggestion?: string;
  severity?: ReviewCommentSeverity;
  source?: ReviewCommentSource;
}

function nextId(): string {
  return `rc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Находит цитату в тексте: точное вхождение, затем — без ведущих пробелов. */
function findQuote(content: string, quote: string, from = 0): number {
  const needle = quote.trim();
  if (!needle) return -1;
  const exact = content.indexOf(needle, from);
  if (exact >= 0) return exact;
  return content.indexOf(needle, 0);
}

/**
 * Ставит комментарий на цитату. Пустая цитата не якорится (`start = end = 0`) и
 * сразу помечается осиротевшей: комментарий к «ничему» бесполезен.
 */
export function anchorReviewComment(
  content: string,
  input: NewReviewComment,
  now = Date.now()
): ReviewComment {
  const quote = input.quote.trim().slice(0, MAX_COMMENT_QUOTE);
  const at = findQuote(content, quote);
  return {
    id: nextId(),
    quote,
    start: at >= 0 ? at : 0,
    end: at >= 0 ? at + quote.length : 0,
    severity: input.severity ?? 'P1',
    status: 'open',
    source: input.source ?? 'author',
    text: input.text.trim(),
    suggestion: input.suggestion?.trim() || undefined,
    orphaned: at < 0,
    createdAt: now,
  };
}

/**
 * Пересчитывает якорь после правки текста. Если цитата стоит на месте — диапазон
 * не трогаем; если сдвинулась — ищем заново; если исчезла — `orphaned`.
 */
export function rebaseReviewComment(content: string, comment: ReviewComment): ReviewComment {
  const quote = comment.quote.trim();
  if (!quote) return { ...comment, orphaned: true };
  const current = content.slice(comment.start, comment.end);
  if (current === quote) {
    return comment.orphaned ? { ...comment, orphaned: false } : comment;
  }
  const at = findQuote(content, quote);
  if (at < 0) return { ...comment, orphaned: true };
  return { ...comment, start: at, end: at + quote.length, orphaned: false };
}

/** Пересчитывает все комментарии главы; порядок и id сохраняются. */
export function rebaseReviewComments(
  content: string,
  comments: ReviewComment[] | undefined
): ReviewComment[] {
  if (!comments?.length) return [];
  return comments.map(comment => rebaseReviewComment(content, comment));
}

/** Открытые комментарии — то, что ещё просит действия. */
export function openReviewComments(comments: ReviewComment[] | undefined): ReviewComment[] {
  return (comments ?? []).filter(comment => comment.status === 'open');
}
