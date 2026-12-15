/**
 * Комментарии из ответа критика: только пункты, у которых есть цитата.
 *
 * Критик присылает `genreFindings` с `evidence`; если цитата реально есть в
 * тексте, замечание становится якорным комментарием. Пункты без цитаты не
 * создаём — осиротевший комментарий хуже, чем запись в «Замечаниях».
 */
import type { CritiqueResult } from '../types/agent';
import type { ReviewComment } from '../types/reviewComment';
import { anchorReviewComment } from './reviewComments';

export const MAX_CRITIC_COMMENTS = 5;

export function commentsFromCritique(
  content: string,
  critique: CritiqueResult | null | undefined,
  existing: ReviewComment[] = []
): ReviewComment[] {
  if (!critique || !content.trim()) return [];
  const seen = new Set(
    existing
      .filter(comment => comment.source === 'critic')
      .map(comment => `${comment.quote}\u0001${comment.text}`)
  );
  /** Повтор фразы в разных местах: каждое новое замечание получает свой якорь. */
  const nextStart = new Map<string, number>();
  for (const comment of existing) {
    const key = comment.quote.trim();
    nextStart.set(key, Math.max(nextStart.get(key) ?? 0, comment.end + 1));
  }
  const comments: ReviewComment[] = [];
  for (const finding of critique.genreFindings ?? []) {
    if (finding.verdict === 'pass') continue;
    const evidence = finding.evidence?.trim() ?? '';
    if (!evidence || !content.includes(evidence)) continue;
    const text = [finding.check, finding.suggestion].filter(Boolean).join(' — ');
    if (!text) continue;
    const key = `${evidence}\u0001${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const quoteKey = evidence.trim();
    const preferred = nextStart.get(quoteKey) ?? 0;
    const comment = anchorReviewComment(
      content,
      {
        quote: evidence,
        text,
        suggestion: finding.suggestion,
        severity: finding.verdict === 'fail' ? 'P1' : 'P2',
        source: 'critic',
      },
      Date.now(),
      preferred
    );
    if (!comment.orphaned) nextStart.set(quoteKey, comment.end + 1);
    comments.push(comment);
    if (comments.length >= MAX_CRITIC_COMMENTS) break;
  }
  return comments;
}
