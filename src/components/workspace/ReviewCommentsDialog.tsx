import React, { useEffect, useMemo, useState } from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { NOTES, REMOVE, WARNING } from '../icons/semantics';
import { useBookStore } from '../../stores/useBookStore';
import type { Chapter } from '../../types/chapter';
import type { ReviewComment, ReviewCommentSeverity, ReviewCommentStatus } from '../../types/reviewComment';
import { openReviewComments, anchorReviewComment } from '../../utils/reviewComments';
import { emitAppCommand } from '../../utils/commandBus';
import { cn } from '@/lib/utils';

interface ReviewCommentsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chapter: Chapter;
}

const STATUS_LABELS: Record<ReviewCommentStatus, string> = {
  open: 'Открыт',
  accepted: 'Принят',
  ignored: 'Игнорирован',
};

/**
 * Список якорных комментариев главы.
 *
 * Колонка в тексте — следующий слой; здесь автор видит цитату, замечание и
 * статус, может закрыть или игнорировать пункт и удалить его. Осиротевший
 * комментарий помечен явно: цитата ушла из текста, замечание осталось.
 */
export const ReviewCommentsDialog: React.FC<ReviewCommentsDialogProps> = ({
  open,
  onOpenChange,
  chapter,
}) => {
  const setStatus = useBookStore(state => state.setReviewCommentStatus);
  const addComment = useBookStore(state => state.addReviewComment);
  const removeComment = useBookStore(state => state.removeReviewComment);
  const [onlyP0, setOnlyP0] = useState(false);
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [quote, setQuote] = useState('');
  const [text, setText] = useState('');
  const [severity, setSeverity] = useState<ReviewCommentSeverity>('P1');

  useEffect(() => {
    if (!open) return;
    setQuote('');
    setText('');
    setSeverity('P1');
    setOnlyP0(false);
    setOnlyOpen(true);
  }, [open]);

  const comments = useMemo(() => {
    let list = chapter.reviewComments ?? [];
    if (onlyOpen) list = openReviewComments(list);
    if (onlyP0) list = list.filter(comment => comment.severity === 'P0');
    // Сначала тяжёлые и открытые, затем по месту в тексте: список читается как
    // маршрут по главе, а не как история добавления.
    const rank = (value: ReviewCommentSeverity) => (value === 'P0' ? 0 : value === 'P1' ? 1 : 2);
    return [...list].sort(
      (left, right) =>
        rank(left.severity) - rank(right.severity) ||
        Number(left.status !== 'open') - Number(right.status !== 'open') ||
        left.start - right.start
    );
  }, [chapter.reviewComments, onlyOpen, onlyP0]);

  const totalOpen = openReviewComments(chapter.reviewComments).length;

  const submit = () => {
    if (!quote.trim() || !text.trim()) return;
    const comment = anchorReviewComment(chapter.content || '', {
      quote,
      text,
      severity,
      source: 'author',
    });
    addComment(chapter.id, comment);
    setQuote('');
    setText('');
    setSeverity('P1');
  };

  const statusButton = (comment: ReviewComment, status: ReviewCommentStatus) => (
    <Button
      key={status}
      variant={comment.status === status ? 'default' : 'outline'}
      size="sm"
      onClick={() => setStatus(chapter.id, comment.id, status)}
      className="h-7 rounded-lg px-2 text-2xs"
    >
      {STATUS_LABELS[status]}
    </Button>
  );

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      icon={<NOTES className="h-5 w-5" />}
      title={`Комментарии к главе ${chapter.number}`}
      description={`Открытых: ${totalOpen} · всего: ${chapter.reviewComments?.length ?? 0}`}
      testId="review-comments-dialog"
    >
      <div className="space-y-1.5 rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-900/40">
        <div className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          Новый комментарий
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            value={quote}
            onChange={event => setQuote(event.target.value)}
            placeholder="Цитата из текста"
            aria-label="Цитата комментария"
            className="min-w-0 flex-1 rounded-xl border border-zinc-200 bg-white px-2 py-1.5 text-xs text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-primary/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <div className="flex items-center gap-1">
            {(['P0', 'P1', 'P2'] as ReviewCommentSeverity[]).map(level => (
              <Button
                key={level}
                variant={severity === level ? 'default' : 'outline'}
                size="sm"
                onClick={() => setSeverity(level)}
                className="h-7 rounded-lg px-2 text-2xs"
              >
                {level}
              </Button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-1.5">
          {/* Замечание — длинный текст: Enter переносит строку, добавляет явный
              Cmd/Ctrl+Enter или кнопка. Обычный Enter больше не создаёт комментарий
              после первого же предложения. */}
          <Textarea
            value={text}
            onChange={event => setText(event.target.value)}
            onKeyDown={event => {
              if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
              event.preventDefault();
              submit();
            }}
            rows={2}
            placeholder="Что не так и что сделать"
            aria-label="Текст комментария"
            data-testid="review-comment-text"
            className="w-auto min-w-[240px] flex-1 resize-y rounded-xl text-xs leading-relaxed"
          />
          <Button
            size="sm"
            onClick={submit}
            disabled={!quote.trim() || !text.trim()}
            className="h-7 shrink-0 rounded-lg px-2 text-2xs"
          >
            Добавить
          </Button>
        </div>
        <p className="text-2xs leading-snug text-muted-foreground">
          Enter — новая строка · Cmd/Ctrl+Enter — добавить. Цитата должна быть в тексте главы; если
          её нет, комментарий сразу станет осиротевшим.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={onlyOpen ? 'default' : 'outline'}
          size="sm"
          onClick={() => setOnlyOpen(value => !value)}
          className="h-7 rounded-lg px-2 text-2xs"
        >
          Только открытые
        </Button>
        <Button
          variant={onlyP0 ? 'default' : 'outline'}
          size="sm"
          onClick={() => setOnlyP0(value => !value)}
          className="h-7 rounded-lg px-2 text-2xs"
        >
          Только P0
        </Button>
      </div>

      {comments.length === 0 ? (
        <p className="rounded-2xl bg-zinc-50 p-4 text-center text-xs text-muted-foreground dark:bg-zinc-900/50">
          {chapter.reviewComments?.length
            ? 'Под фильтр ничего не подходит.'
            : 'Комментариев пока нет: они появятся после критика или детекторов.'}
        </p>
      ) : (
        <ul className="space-y-2" data-testid="review-comments-list">
          {comments.map(comment => (
            <li
              key={comment.id}
              data-testid={`review-comment-${comment.id}`}
              className={cn(
                'space-y-1.5 rounded-2xl border p-3',
                comment.orphaned
                  ? 'border-warning/30 bg-warning/10 dark:border-warning/40'
                  : 'border-zinc-200/80 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-900/40'
              )}
            >
              <div className="flex flex-wrap items-center gap-1.5 text-2xs">
                <span className="rounded-full bg-zinc-200 px-1.5 py-0.5 font-semibold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                  {comment.severity}
                </span>
                <span className="text-muted-foreground">{comment.source}</span>
                {comment.orphaned && (
                  <span className="flex items-center gap-1 text-warning dark:text-warning">
                    <WARNING className="h-3 w-3" /> цитата не найдена
                  </span>
                )}
              </div>
              <blockquote className="border-l-2 border-zinc-300 pl-2 text-2xs italic leading-snug text-muted-foreground dark:border-zinc-700">
                «{comment.quote || 'без цитаты'}»
              </blockquote>
              <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                {comment.text}
              </p>
              {comment.suggestion && (
                <p className="text-2xs leading-snug text-muted-foreground">
                  Совет: {comment.suggestion}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    emitAppCommand({ type: 'focus-style-quote', quote: comment.quote });
                    onOpenChange(false);
                  }}
                  disabled={!comment.quote.trim() || comment.orphaned}
                  className="h-7 rounded-lg px-2 text-2xs"
                >
                  В тексте
                </Button>
                {(['open', 'accepted', 'ignored'] as ReviewCommentStatus[]).map(status =>
                  statusButton(comment, status)
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => removeComment(chapter.id, comment.id)}
                  className="ml-auto h-7 gap-1 rounded-lg px-2 text-2xs text-muted-foreground hover:text-danger"
                >
                  <REMOVE className="h-3 w-3" /> Удалить
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </ModalShell>
  );
};
