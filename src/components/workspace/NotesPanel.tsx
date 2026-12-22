// icon-allow-file: крестик удаляет/закрывает заметку и сноску — один смысл в файле
import React, { useMemo, useRef, useState } from 'react';
import type { Chapter } from '../../types/book';
import type { ReviewComment } from '../../types/reviewComment';
import { useBookStore } from '../../stores/useBookStore';
import {
  parseFootnotes,
  updateFootnoteText,
  removeFootnote,
  renumberFootnotes,
} from '../../utils/footnotes';
import { anchorReviewComment } from '../../utils/reviewComments';
import { emitAppCommand } from '../../utils/commandBus';
import { AutoTextarea } from '../ui/auto-textarea';
import { ADD, CLOSE, NOTES } from '../icons/semantics';
import { cn } from '@/lib/utils';
import {
  clampNotesPanelWidth,
  getWorkspacePanelWidths,
  NOTES_PANEL_WIDTH_MAX,
  NOTES_PANEL_WIDTH_MIN,
  setNotesPanelWidth,
} from '../../utils/uiPrefs';

/** Короткий фрагмент текста вокруг метки сноски — как цитата в поле заметок. */
function footnoteExcerpt(body: string, number: number): string {
  const marker = `[^${number}]`;
  const at = body.indexOf(marker);
  if (at < 0) return '';
  const start = Math.max(0, at - 34);
  const end = Math.min(body.length, at + marker.length + 34);
  return body
    .slice(start, end)
    .replace(/\[\^\d+\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Единая панель «Заметки»: короткие мысли автора и сноски в одном месте.
 *
 * Сноски по-прежнему живут в разметке главы (`[^N]`) и уходят в экспорт, а
 * заметки — в `reviewComments`; но для автора это один список карточек у текста:
 * цитата-подсказка, растущее поле без тяжёлой рамки, маленькие действия.
 * Клик по номеру в тексте находит нужную карточку, а кнопка «В тексте»
 * возвращает к процитированному фрагменту.
 */
export const NotesPanel: React.FC<{
  chapter: Chapter;
  content: string;
  onChangeContent: (value: string) => void;
  placement: 'right' | 'bottom';
  onClose?: () => void;
  /** Выделенный сейчас фрагмент текста — якорь новой заметки. */
  getSelectionText?: () => string;
  /** Новая заметка из контекстного меню/панели: её поле получает фокус. */
  focusCommentId?: string | null;
  className?: string;
}> = ({
  chapter,
  content,
  onChangeContent,
  placement,
  onClose,
  getSelectionText,
  focusCommentId,
  className,
}) => {
  const addReviewComment = useBookStore(state => state.addReviewComment);
  const removeReviewComment = useBookStore(state => state.removeReviewComment);
  const updateReviewCommentText = useBookStore(state => state.updateReviewCommentText);
  const parsed = useMemo(() => parseFootnotes(content), [content]);
  const comments = useMemo(
    () => [...(chapter.reviewComments ?? [])].sort((a, b) => a.start - b.start),
    [chapter.reviewComments]
  );
  const [localFocusId, setLocalFocusId] = useState<string | null>(null);
  const activeFocusId = focusCommentId ?? localFocusId;
  const [panelWidth, setPanelWidth] = useState(() => getWorkspacePanelWidths().notes);
  const resizeRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const canResize = placement === 'right';

  const commitPanelWidth = (next: number) => {
    const clamped = clampNotesPanelWidth(next);
    setPanelWidth(clamped);
    setNotesPanelWidth(clamped);
    return clamped;
  };

  const onResizePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeRef.current = { startX: event.clientX, startWidth: panelWidth };
  };

  const onResizePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeRef.current;
    if (!drag) return;
    setPanelWidth(clampNotesPanelWidth(drag.startWidth + (drag.startX - event.clientX)));
  };

  const onResizePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeRef.current;
    if (!drag) return;
    resizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    commitPanelWidth(drag.startWidth + (drag.startX - event.clientX));
  };

  const onResizeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 48 : 16;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      commitPanelWidth(panelWidth + step);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      commitPanelWidth(panelWidth - step);
    } else if (event.key === 'Home') {
      event.preventDefault();
      commitPanelWidth(NOTES_PANEL_WIDTH_MAX);
    } else if (event.key === 'End') {
      event.preventDefault();
      commitPanelWidth(NOTES_PANEL_WIDTH_MIN);
    }
  };

  const addNote = (quoteOverride?: string) => {
    const selected = (quoteOverride ?? getSelectionText?.() ?? '').trim();
    const created = anchorReviewComment(chapter.content || '', {
      quote: selected,
      text: '',
      severity: 'P2',
      source: 'author',
    });
    const note: ReviewComment = {
      ...created,
      // Общая мысль автора без якоря — нормальная заметка, не «осиротевшая».
      orphaned: selected ? created.orphaned : false,
    };
    addReviewComment(chapter.id, note);
    setLocalFocusId(note.id);
  };

  const items = useMemo(() => {
    type Item =
      | {
          kind: 'footnote';
          key: string;
          position: number;
          number: number;
          text: string;
          excerpt: string;
        }
      | {
          kind: 'comment';
          key: string;
          position: number;
          comment: ReviewComment;
        };
    const list: Item[] = [];
    for (const note of parsed.footnotes) {
      const at = parsed.body.indexOf(`[^${note.number}]`);
      list.push({
        kind: 'footnote',
        key: `fn-${note.number}`,
        position: at < 0 ? Number.MAX_SAFE_INTEGER : at,
        number: note.number,
        text: note.text,
        excerpt: footnoteExcerpt(parsed.body, note.number),
      });
    }
    for (const comment of comments) {
      list.push({
        kind: 'comment',
        key: `cm-${comment.id}`,
        position: comment.start ?? Number.MAX_SAFE_INTEGER,
        comment,
      });
    }
    return list.sort((left, right) => left.position - right.position);
  }, [parsed, comments]);

  const focusQuote = (quote: string) => {
    if (!quote.trim()) return;
    emitAppCommand({ type: 'focus-style-quote', quote });
  };

  return (
    <aside
      data-testid="footnotes-panel"
      data-notes-panel="true"
      data-placement={placement}
      aria-label="Заметки главы"
      style={placement === 'right' ? { width: panelWidth } : undefined}
      className={cn(
        placement === 'right'
          ? 'relative flex shrink-0 flex-col self-stretch border-l border-zinc-200/80 py-2 pl-3 pr-2.5 scrollbar-soft dark:border-zinc-800'
          : 'mb-2 flex max-h-60 flex-col rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 scrollbar-soft dark:border-zinc-800 dark:bg-zinc-900/60',
        className
      )}
    >
      {canResize && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Изменить ширину панели заметок"
          aria-valuemin={NOTES_PANEL_WIDTH_MIN}
          aria-valuemax={NOTES_PANEL_WIDTH_MAX}
          aria-valuenow={panelWidth}
          tabIndex={0}
          data-testid="notes-panel-resizer"
          className="absolute inset-y-0 left-0 z-20 w-3 -translate-x-1/2 cursor-col-resize touch-none bg-transparent transition-colors hover:bg-primary/20 focus:outline-none focus-visible:bg-primary/25"
          onPointerDown={onResizePointerDown}
          onPointerMove={onResizePointerMove}
          onPointerUp={onResizePointerUp}
          onPointerCancel={onResizePointerUp}
          onKeyDown={onResizeKeyDown}
        />
      )}
      <div className="mb-2 flex min-w-0 items-center justify-between gap-1 px-0.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <NOTES className="h-3.5 w-3.5 shrink-0 text-primary" />
          <h2 className="truncate text-2xs font-semibold text-foreground">Заметки</h2>
          {items.length > 0 && (
            <span
              data-testid="notes-count"
              className="shrink-0 rounded-full bg-muted px-1.5 text-2xs tabular-nums text-muted-foreground"
            >
              {items.length}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5 pr-0.5">
          <button
            type="button"
            data-testid="notes-add"
            aria-label="Добавить заметку к выделенному фрагменту"
            onClick={() => addNote()}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-1.5 text-2xs font-semibold text-primary transition-colors hover:bg-primary/10"
            title="Добавить заметку к выделенному фрагменту"
          >
            <ADD className="h-3 w-3 shrink-0" />
            <span className="whitespace-nowrap">Заметка</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Свернуть заметки"
              data-testid="notes-close"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-zinc-100 hover:text-foreground dark:hover:bg-zinc-800"
            >
              <CLOSE className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <p className="rounded-xl bg-zinc-50 px-2.5 py-2 text-2xs leading-relaxed text-muted-foreground dark:bg-zinc-800/40">
          Короткие мысли о тексте и сноски появятся здесь. Выделите фрагмент и нажмите
          «Заметка» или «Сноска» на панели форматирования.
        </p>
      ) : (
        <ol className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
          {items.map(item =>
            item.kind === 'footnote' ? (
              <li
                key={item.key}
                data-testid={`note-footnote-${item.number}`}
                className="group rounded-xl border border-transparent px-1.5 py-1 transition-colors hover:border-zinc-200/80 hover:bg-white/70 dark:hover:border-zinc-800"
              >
                <div className="flex items-start gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const input = document.querySelector<HTMLTextAreaElement>(
                        `[data-testid="footnote-note-${item.number}"]`
                      );
                      input?.focus();
                    }}
                    aria-label={`Сноска ${item.number}`}
                    className="mt-0.5 inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-primary/10 px-1 text-2xs font-semibold tabular-nums text-primary"
                  >
                    {item.number}
                  </button>
                  <div className="min-w-0 flex-1">
                    {item.excerpt && (
                      <button
                        type="button"
                        onClick={() => focusQuote(item.excerpt)}
                        title="Показать место в тексте"
                        className="block w-full truncate text-left text-2xs italic text-muted-foreground hover:text-foreground"
                      >
                        {item.excerpt}
                      </button>
                    )}
                    <AutoTextarea
                      value={item.text}
                      onValueChange={value =>
                        onChangeContent(updateFootnoteText(content, item.number, value))
                      }
                      rows={1}
                      maxRows={8}
                      data-testid={`footnote-note-${item.number}`}
                      aria-label={`Текст сноски ${item.number}`}
                      placeholder="Короткая мысль…"
                      className="w-full rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-xs leading-relaxed text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 hover:border-zinc-200/80 hover:bg-white focus:border-primary/40 focus:bg-white dark:hover:border-zinc-700 dark:hover:bg-zinc-900 dark:focus:border-primary/50 dark:focus:bg-zinc-900"
                    />
                  </div>
                  <button
                    type="button"
                    aria-label={`Удалить сноску ${item.number}`}
                    data-testid={`footnote-remove-${item.number}`}
                    onClick={() =>
                      onChangeContent(renumberFootnotes(removeFootnote(content, item.number)))
                    }
                    className="mt-1 rounded-lg p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <CLOSE className="h-3 w-3" />
                  </button>
                </div>
              </li>
            ) : (
              <li
                key={item.key}
                data-testid={`chapter-comment-${item.comment.id}`}
                className={cn(
                  'group rounded-xl border border-transparent px-1.5 py-1 transition-colors hover:border-zinc-200/80 hover:bg-white/70 dark:hover:border-zinc-800',
                  activeFocusId === item.comment.id && 'border-primary/30 bg-white/60 dark:bg-zinc-900/60'
                )}
              >
                <div className="flex items-start gap-1.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/50" />
                  <div className="min-w-0 flex-1">
                    {item.comment.quote && (
                      <button
                        type="button"
                        onClick={() => focusQuote(item.comment.quote)}
                        title="Показать место в тексте"
                        className="block w-full truncate text-left text-2xs italic text-muted-foreground hover:text-foreground"
                      >
                        «{item.comment.quote}»
                      </button>
                    )}
                    {item.comment.orphaned && item.comment.quote && (
                      <span className="block text-2xs text-warning">цитата изменилась</span>
                    )}
                    <AutoTextarea
                      value={item.comment.text}
                      onValueChange={value =>
                        updateReviewCommentText(chapter.id, item.comment.id, value)
                      }
                      rows={1}
                      maxRows={10}
                      autoFocus={activeFocusId === item.comment.id}
                      data-testid={`note-comment-${item.comment.id}`}
                      aria-label="Текст заметки"
                      placeholder="Короткая мысль…"
                      className="w-full rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-xs leading-relaxed text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 hover:border-zinc-200/80 hover:bg-white focus:border-primary/40 focus:bg-white dark:hover:border-zinc-700 dark:hover:bg-zinc-900 dark:focus:border-primary/50 dark:focus:bg-zinc-900"
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="Удалить заметку"
                    data-testid={`note-comment-remove-${item.comment.id}`}
                    onClick={() => removeReviewComment(chapter.id, item.comment.id)}
                    className="mt-1 rounded-lg p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <CLOSE className="h-3 w-3" />
                  </button>
                </div>
              </li>
            )
          )}
        </ol>
      )}
    </aside>
  );
};
