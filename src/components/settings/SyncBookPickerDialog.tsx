import React, { useEffect, useMemo, useState } from 'react';
import type { BookMetadata } from '../../types/book';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Checkbox } from '../ui/checkbox';
import { LIBRARY } from '../icons/semantics';

/**
 * Выбор книг для синхронизации в отдельном окне.
 *
 * Список библиотеки может быть большим, поэтому карточка настроек показывает
 * только сводку, а поиск и отметки живут здесь — с прокруткой и счётчиком.
 */
export const SyncBookPickerDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  books: readonly BookMetadata[];
  selectedIds: readonly string[];
  onApply: (ids: string[]) => void;
}> = ({ open, onOpenChange, books, selectedIds, onApply }) => {
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<Set<string>>(() => new Set(selectedIds));

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setDraft(new Set(selectedIds));
  }, [open, selectedIds]);

  const filtered = useMemo(() => {
    const probe = query.trim().toLowerCase();
    if (!probe) return books;
    return books.filter(book => book.title.toLowerCase().includes(probe));
  }, [books, query]);

  const toggle = (id: string, checked: boolean) => {
    setDraft(prev => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const selectAll = () => setDraft(new Set(books.map(book => book.id)));
  const clearAll = () => setDraft(new Set());

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      icon={<LIBRARY className="h-5 w-5" />}
      title="Книги для синхронизации"
      description="Отметьте книги, которые переносятся через папку и попадают в ручной пакет."
      testId="sync-book-picker"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} className="rounded-xl text-xs">
            Отмена
          </Button>
          <Button
            type="button"
            onClick={() => {
              onApply(books.filter(book => draft.has(book.id)).map(book => book.id));
              onOpenChange(false);
            }}
            data-testid="sync-books-apply"
            className="rounded-xl text-xs"
          >
            Готово
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Поиск по названию…"
            aria-label="Поиск книги для синхронизации"
            data-testid="sync-book-search"
            className="min-w-[180px] flex-1 rounded-xl text-xs"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={selectAll}
            data-testid="sync-books-select-all"
            className="h-8 rounded-xl px-2.5 text-2xs"
          >
            Выбрать все
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={clearAll}
            data-testid="sync-books-clear"
            className="h-8 rounded-xl px-2.5 text-2xs"
          >
            Снять все
          </Button>
        </div>

        <div
          className="flex items-center justify-between text-2xs text-muted-foreground"
          data-testid="sync-books-counter"
        >
          <span>
            Выбрано {draft.size} из {books.length}
          </span>
          {query.trim() && <span>Найдено: {filtered.length}</span>}
        </div>

        {books.length === 0 ? (
          <p className="rounded-xl bg-muted/30 p-4 text-xs text-muted-foreground">
            В библиотеке пока нет книг.
          </p>
        ) : filtered.length === 0 ? (
          <p
            data-testid="sync-books-empty"
            className="rounded-xl bg-muted/30 p-4 text-xs text-muted-foreground"
          >
            Ничего не найдено — измените запрос.
          </p>
        ) : (
          <div
            className="max-h-72 space-y-1 overflow-y-auto rounded-xl border border-border p-1.5 scrollbar-soft"
            data-testid="sync-book-list"
          >
            {filtered.map(book => (
              <label
                key={book.id}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-muted/50"
              >
                <Checkbox
                  checked={draft.has(book.id)}
                  onCheckedChange={value => toggle(book.id, value === true)}
                  data-testid={`sync-book-option-${book.id}`}
                />
                <span className="min-w-0 flex-1 truncate text-foreground">{book.title}</span>
              </label>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
};
