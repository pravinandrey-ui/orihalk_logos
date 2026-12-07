/**
 * Абзац рукописи в текстовом режиме разметки.
 *
 * Действия в жёлобе видны **всегда**, без `opacity-0` и `group-hover`: на
 * тач-устройстве наведения нет, и разметка была недоступна вовсе. Заголовок
 * рисуется строкой в потоке (крупнее и приглушённо), а не скрывается во врезке:
 * раньше автор видел название только обрезанным в полосе границы и не понимал,
 * где именно стоит заголовок в тексте.
 */
import React from 'react';
import { Flag, Heading2, Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface MarkupParagraphRowProps {
  paragraph: number;
  text: string;
  heading: boolean;
  /** Врезка границы стоит прямо над этой строкой — низ у неё скруглён. */
  underMark: boolean;
  /** С этой строки начинается книга (фронт-маттер выше не входит в главы). */
  bookStart: boolean;
  /** Текст уже разбит на кусочки подсветкой поиска (или `null`). */
  segments: React.ReactNode | null;
  editing: boolean;
  draft: string;
  onDraft: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
  /** Правка названия по клику на строку-заголовок: то же название, что во врезке. */
  onStartEditing: () => void;
  onStartChapter: () => void;
  onToggleHeading: () => void;
  onToggleBookStart: () => void;
  /** Граница уже стоит на этой строке — «начать главу здесь» не нужно. */
  hasMark: boolean;
}

export const MarkupParagraphRow: React.FC<MarkupParagraphRowProps> = ({
  paragraph,
  text,
  heading,
  underMark,
  bookStart,
  segments,
  editing,
  draft,
  onDraft,
  onCommit,
  onCancel,
  onStartEditing,
  onStartChapter,
  onToggleHeading,
  onToggleBookStart,
  hasMark,
}) => (
  <div
    data-testid="book-import-markup-paragraph"
    data-paragraph={paragraph}
    data-heading={heading ? 'true' : undefined}
    className="flex items-start gap-1.5"
  >
    <div className="mt-0.5 flex shrink-0 items-center gap-0.5">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onStartChapter}
        disabled={hasMark}
        aria-label="Начать главу здесь"
        title="Начать главу здесь"
        className="h-6 w-6 rounded-lg p-0 text-muted-foreground disabled:opacity-30"
      >
        <Plus className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onToggleHeading}
        aria-label={heading ? 'Вернуть строку в текст' : 'Сделать заголовком'}
        title={heading ? 'Вернуть строку в текст' : 'Сделать заголовком'}
        className={cn('h-6 w-6 rounded-lg p-0', heading ? 'text-primary' : 'text-muted-foreground')}
      >
        {heading ? <Minus className="h-3.5 w-3.5" /> : <Heading2 className="h-3.5 w-3.5" />}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onToggleBookStart}
        aria-label={bookStart ? 'Вернуть абзацы выше в книгу' : 'Начать книгу здесь'}
        title={bookStart ? 'Вернуть абзацы выше в книгу' : 'Начать книгу здесь'}
        className={cn('h-6 w-6 rounded-lg p-0', bookStart ? 'text-primary' : 'text-muted-foreground')}
      >
        <Flag className="h-3.5 w-3.5" />
      </Button>
    </div>

    {editing ? (
      <Input
        autoFocus
        value={draft}
        data-testid="book-import-markup-heading-input"
        onChange={event => onDraft(event.target.value)}
        onBlur={onCommit}
        onKeyDown={event => {
          if (event.key === 'Enter') onCommit();
          if (event.key === 'Escape') onCancel();
        }}
        className="h-7 flex-1 rounded-lg text-xs"
      />
    ) : (
      <div
        role={heading ? 'button' : undefined}
        tabIndex={heading ? 0 : undefined}
        aria-label={heading ? 'Переименовать главу' : undefined}
        title={heading ? 'Переименовать главу' : undefined}
        onClick={heading ? onStartEditing : undefined}
        onKeyDown={
          heading
            ? event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onStartEditing();
                }
              }
            : undefined
        }
        className={cn(
          'min-w-0 flex-1',
          heading
            ? cn(
                'cursor-text whitespace-pre-line text-sm font-semibold leading-snug tracking-tight text-zinc-900 outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring dark:text-zinc-50',
                underMark && 'pb-2'
              )
            : 'whitespace-pre-line rounded-md indent-6 text-sm leading-relaxed text-zinc-800 dark:text-zinc-200'
        )}
      >
        {segments ?? text}
      </div>
    )}
  </div>
);
