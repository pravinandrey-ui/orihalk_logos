import React, { useEffect, useRef } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { cn } from '@/lib/utils';
import { ArrowDown, ArrowUp, CaseSensitive, Replace, ReplaceAll, Search, X } from 'lucide-react';
import type { EditorSearchController } from './useEditorSearch';

/**
 * Панель поиска и замены в главе.
 *
 * Живёт **в потоке** под строкой действий: она не перекрывает абзацы, а
 * сдвигает их, поэтому автор всегда видит, где ищет. Панель ничего не пишет в
 * книгу сама — все записи идут через контроллер (`updateChapterContent` в
 * `ChapterEditor`), а подсветку совпадений рисуют редакторы по тем же
 * диапазонам.
 *
 * Клавиши: `Esc` — закрыть и вернуть фокус в текст, `Enter` — следующее
 * совпадение, `Shift+Enter` — предыдущее.
 */
export const EditorSearchBar: React.FC<{
  controller: EditorSearchController;
  className?: string;
}> = ({ controller, className }) => {
  const inputRef = useRef<HTMLInputElement>(null);

  // Панель открылась — курсор в поле поиска: это то, что автор ждёт от Ctrl+F.
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      controller.close();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.shiftKey) controller.prev();
      else controller.next();
    }
  };

  return (
    <div
      role="search"
      aria-label="Поиск и замена в главе"
      data-testid="editor-search"
      onKeyDown={handleKeyDown}
      className={cn(
        'flex shrink-0 flex-wrap items-center gap-1.5 rounded-xl border border-zinc-200/80 bg-white/80 px-2 py-1.5 shadow-sm dark:border-zinc-800/80 dark:bg-zinc-900/80',
        className
      )}
    >
      <div className="relative min-w-0 flex-1 basis-40">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={inputRef}
          value={controller.query}
          onChange={event => controller.setQuery(event.target.value)}
          placeholder="Найти в главе"
          aria-label="Найти в главе"
          data-testid="editor-search-input"
          className="h-8 rounded-lg pl-8 text-xs"
        />
      </div>

      <span
        className="shrink-0 px-1 text-2xs tabular-nums text-muted-foreground"
        data-testid="editor-search-counter"
      >
        {controller.label}
      </span>

      <div className="flex shrink-0 items-center">
        <Button
          variant="ghost"
          size="sm"
          onClick={controller.prev}
          disabled={controller.matches.length === 0}
          aria-label="Предыдущее совпадение"
          className="h-8 w-8 rounded-lg p-0"
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={controller.next}
          disabled={controller.matches.length === 0}
          aria-label="Следующее совпадение"
          className="h-8 w-8 rounded-lg p-0"
        >
          <ArrowDown className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="relative min-w-0 flex-1 basis-36">
        <Input
          value={controller.replacement}
          onChange={event => controller.setReplacement(event.target.value)}
          placeholder="Заменить на"
          aria-label="Заменить на"
          data-testid="editor-search-replacement"
          className="h-8 rounded-lg text-xs"
        />
      </div>

      <Button
        variant="outline"
        size="sm"
        onClick={controller.replaceCurrent}
        disabled={controller.matches.length === 0}
        data-testid="editor-search-replace"
        className="h-8 shrink-0 gap-1 rounded-lg px-2 text-2xs"
      >
        <Replace className="h-3.5 w-3.5" /> Заменить
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={controller.replaceAll}
        disabled={controller.matches.length === 0}
        data-testid="editor-search-replace-all"
        className="h-8 shrink-0 gap-1 rounded-lg px-2 text-2xs"
      >
        <ReplaceAll className="h-3.5 w-3.5" /> Заменить всё
      </Button>

      <button
        type="button"
        onClick={() => controller.setCaseSensitive(!controller.caseSensitive)}
        aria-pressed={controller.caseSensitive}
        aria-label="Учитывать регистр"
        title="Учитывать регистр"
        data-testid="editor-search-case"
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800',
          controller.caseSensitive && 'bg-primary/10 text-primary hover:bg-primary/15'
        )}
      >
        <CaseSensitive className="h-4 w-4" />
      </button>

      <Button
        variant="ghost"
        size="sm"
        onClick={controller.close}
        aria-label="Закрыть поиск"
        data-testid="editor-search-close"
        className="h-8 w-8 shrink-0 rounded-lg p-0"
      >
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
};
