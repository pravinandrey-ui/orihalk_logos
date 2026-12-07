/**
 * Врезка границы главы в текстовом режиме разметки.
 *
 * Это служебная полоса **над** строкой заголовка, а не замена ей: полное
 * название живёт строкой в потоке (`MarkupParagraphRow`), а здесь — номер главы,
 * объём и действия. Название правится в обоих местах, источник один — марка
 * (`onRename`), поэтому список глав и текст не могут разойтись.
 */
import React from 'react';
import { Bookmark, Minus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { ChapterMark } from '../../../utils/manuscriptImport/types';

interface MarkupMarkRowProps {
  chapter: number;
  mark: ChapterMark;
  label: string;
  words: number;
  editing: boolean;
  draft: string;
  onDraft: (value: string) => void;
  onStartEditing: () => void;
  onCommit: () => void;
  onCancel: () => void;
  onRemove: () => void;
  onToggleBookStart: () => void;
}

export const MarkupMarkRow: React.FC<MarkupMarkRowProps> = ({
  chapter,
  mark,
  label,
  words,
  editing,
  draft,
  onDraft,
  onStartEditing,
  onCommit,
  onCancel,
  onRemove,
  onToggleBookStart,
}) => (
  <div
    data-testid="book-import-mark"
    tabIndex={0}
    role="group"
    aria-label={`Граница главы: ${label}`}
    onKeyDown={event => {
      // Удаление с самой врезки; поле названия обрабатывает клавиши само.
      if (event.target !== event.currentTarget) return;
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        onRemove();
      }
    }}
    className="mt-3 flex items-start gap-2 rounded-t-2xl rounded-b-md border border-b-0 border-primary/30 bg-primary/5 px-3 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
  >
    <span className="mt-0.5 shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 font-mono text-2xs font-semibold text-primary">
      Глава {chapter + 1}
    </span>
    {editing ? (
      <Input
        autoFocus
        value={draft}
        data-testid="book-import-mark-title-input"
        onChange={event => onDraft(event.target.value)}
        onBlur={onCommit}
        onKeyDown={event => {
          if (event.key === 'Enter') onCommit();
          if (event.key === 'Escape') onCancel();
        }}
        className="h-7 flex-1 rounded-lg text-xs"
      />
    ) : (
      <button
        type="button"
        data-testid="book-import-mark-title"
        onClick={onStartEditing}
        // Название не обрезается: автор должен видеть, что именно стоит на границе.
        className="min-w-0 flex-1 whitespace-normal break-words text-left text-xs font-semibold leading-snug text-zinc-800 hover:text-primary dark:text-zinc-100"
        title="Переименовать главу"
      >
        {label}
      </button>
    )}
    <span className="mt-0.5 shrink-0 font-mono text-2xs text-muted-foreground">
      {words.toLocaleString('ru-RU')} сл.
    </span>
    <Button
      type="button"
      variant="ghost"
      size="sm"
      data-testid="book-import-mark-book-start"
      aria-label={mark.head ? 'Вернуть титул в книгу' : 'Начать книгу с этой главы'}
      title={mark.head ? 'Вернуть титул в книгу' : 'Начать книгу с этой главы'}
      onClick={onToggleBookStart}
      className={`h-6 w-6 shrink-0 rounded-lg p-0 ${mark.head ? 'text-primary' : 'text-muted-foreground'}`}
    >
      <Bookmark className="h-3.5 w-3.5" />
    </Button>
    <Button
      type="button"
      variant="ghost"
      size="sm"
      data-testid="book-import-mark-remove"
      aria-label={`Убрать границу главы ${chapter + 1}`}
      onClick={onRemove}
      className="h-6 w-6 shrink-0 rounded-lg p-0 text-muted-foreground hover:text-danger"
    >
      <Minus className="h-3.5 w-3.5" />
    </Button>
  </div>
);
