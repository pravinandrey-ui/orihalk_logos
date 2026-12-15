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

/** Все вхождения цитаты в тексте (перекрытия не нужны). */
function quoteOccurrences(content: string, quote: string): number[] {
  const needle = quote.trim();
  const found: number[] = [];
  if (!needle) return found;
  let from = 0;
  while (from <= content.length) {
    const at = content.indexOf(needle, from);
    if (at < 0) break;
    found.push(at);
    from = at + Math.max(1, needle.length);
  }
  return found;
}

/**
 * Ближайшее к подсказке вхождение. Повторяющаяся фраза в разных местах главы
 * обязана дать два разных якоря для двух замечаний: без подсказки оба легли бы
 * на первое вхождение, и правка одного места «применила» бы чужое замечание.
 */
function findQuote(content: string, quote: string, preferred = 0): number {
  const positions = quoteOccurrences(content, quote);
  if (positions.length === 0) return -1;
  // Подсказка — «ищи не раньше этого места»: так второе замечание получает
  // следующий повтор, а сдвинутое правкой — ближайший справа от старого якоря.
  const forward = positions.find(at => at >= preferred);
  return forward ?? positions[positions.length - 1];
}

/**
 * Ставит комментарий на цитату. Пустая цитата не якорится (`start = end = 0`) и
 * сразу помечается осиротевшей: комментарий к «ничему» бесполезен.
 */
export function anchorReviewComment(
  content: string,
  input: NewReviewComment,
  now = Date.now(),
  /** Где автор уже видел эту цитату: разводит повторы по разным местам. */
  preferred = 0
): ReviewComment {
  const quote = input.quote.trim().slice(0, MAX_COMMENT_QUOTE);
  const at = findQuote(content, quote, preferred);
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
  // Ориентир — старый якорь: если фраза повторяется, комментарий возвращается
  // на своё место, а не прыгает к первому совпадению в главе.
  const at = findQuote(content, quote, comment.start);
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
