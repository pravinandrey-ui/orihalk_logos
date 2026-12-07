import React from 'react';
import { BookMetadata } from '../../types/book';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { countLabel } from '../../utils/pluralize';
import { formatMetadataVolume } from '../../utils/volumeCounters';
import { useVolumePrefsStore } from '../../stores/useVolumePrefsStore';
import { cn } from '@/lib/utils';

interface BookPickerProps {
  books: BookMetadata[];
  selectedIds: Set<string>;
  onChange: (ids: Set<string>) => void;
}

/**
 * Список книг с чекбоксами: одна / несколько / все книги пользователя для
 * выгрузки. По умолчанию мастер предвыбирает открытую книгу (или первую).
 */
export const BookPicker: React.FC<BookPickerProps> = ({ books, selectedIds, onChange }) => {
  // Объём книги в списке — та же комбинация счётчиков, что и в остальном UI.
  const counterFormats = useVolumePrefsStore(state => state.formats);

  const toggle = (id: string, checked: boolean) => {
    const next = new Set(selectedIds);
    if (checked) next.add(id);
    else next.delete(id);
    onChange(next);
  };

  const selectAll = () => onChange(new Set(books.map(book => book.id)));
  const clearAll = () => onChange(new Set());

  return (
    <div className="space-y-2.5 rounded-2xl border border-zinc-200/80 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
          Выбрано: {countLabel(selectedIds.size, ['книга', 'книги', 'книг'])}
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={selectAll}
            className="h-7 rounded-lg text-2xs"
          >
            Выбрать все
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={clearAll}
            className="h-7 rounded-lg text-2xs"
          >
            Снять все
          </Button>
        </div>
      </div>

      <ul className="max-h-56 space-y-1 overflow-y-auto scrollbar-soft">
        {books.map(book => {
          const checked = selectedIds.has(book.id);
          return (
            <li key={book.id}>
              <label
                className={cn(
                  'flex cursor-pointer items-start gap-2.5 rounded-xl border px-2.5 py-2 transition-colors',
                  checked
                    ? 'border-primary/25 bg-primary/10 dark:border-primary/30 dark:bg-primary/15'
                    : 'border-transparent hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
                )}
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={value => toggle(book.id, value === true)}
                  className="mt-0.5"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                      {book.title}
                    </span>
                    {book.kind === 'story' && (
                      <Badge className="rounded-lg bg-warning/10 text-2xs text-warning dark:bg-warning/15 dark:text-warning">
                        рассказ
                      </Badge>
                    )}
                  </span>
                  <span className="mt-0.5 block text-2xs text-muted-foreground dark:text-muted-foreground">
                    {book.genre || 'Проза'} ·{' '}
                    {countLabel(book.chapterCount, ['глава', 'главы', 'глав'])} ·{' '}
                    {formatMetadataVolume(book, counterFormats)}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
