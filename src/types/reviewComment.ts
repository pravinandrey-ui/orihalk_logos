/**
 * Якорный комментарий к главе: замечание стоит на цитате, а не «где-то в
 * списке». Диапазон хранится в символах текста; после правки он пересчитывается
 * по цитате, а если цитата исчезла — комментарий помечается осиротевшим.
 *
 * Это не канон и не второй текст: комментарии живут в главе, но не попадают в
 * промпты, пока автор явно не отправит их в ревизию.
 */
export type ReviewCommentSeverity = 'P0' | 'P1' | 'P2';
export type ReviewCommentStatus = 'open' | 'accepted' | 'ignored';
export type ReviewCommentSource = 'critic' | 'detector' | 'author' | 'beta' | 'continuity';

export interface ReviewComment {
  id: string;
  /** Дословная цитата, на которой стоит комментарий. */
  quote: string;
  /** Начало диапазона в тексте главы (символы). */
  start: number;
  /** Конец диапазона, не включая. */
  end: number;
  severity: ReviewCommentSeverity;
  status: ReviewCommentStatus;
  source: ReviewCommentSource;
  /** Текст замечания. */
  text: string;
  /** Что сделать; необязательно. */
  suggestion?: string;
  /** Цитата больше не найдена: комментарий не привязан к тексту. */
  orphaned?: boolean;
  createdAt: number;
}
