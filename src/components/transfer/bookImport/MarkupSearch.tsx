/**
 * Поле поиска по тексту рукописи на шаге «Главы».
 *
 * Одна панель на два вида шага: в текстовом режиме она ищет по абзацам и
 * подкручивает текст к совпадению, в режиме списка — фильтрует главы по
 * названию. Компонент ничего не ищет сам: совпадения считает
 * `utils/manuscriptImport/search.ts`, он только рисует поле, счётчик и стрелки —
 * правка правил поиска не трогает разметку.
 */
import React from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface MarkupSearchProps {
  value: string;
  onChange: (value: string) => void;
  /** Подпись счётчика: «3 из 12» или «нет совпадений». */
  label: string;
  onPrev: () => void;
  onNext: () => void;
  /** Есть ли куда прыгать: без совпадений стрелки не работают. */
  hasMatches: boolean;
  placeholder?: string;
  className?: string;
  inputRef?: React.Ref<HTMLInputElement>;
}

export const MarkupSearch: React.FC<MarkupSearchProps> = ({
  value,
  onChange,
  label,
  onPrev,
  onNext,
  hasMatches,
  placeholder = 'Искать в тексте',
  className,
  inputRef,
}) => (
  <div
    data-testid="book-import-search"
    className={cn('flex items-center gap-1.5', className)}
  >
    <div className="relative min-w-0 flex-1">
      <Search
        className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <input
        ref={inputRef}
        type="search"
        value={value}
        data-testid="book-import-search-input"
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            onChange('');
            return;
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            if (event.shiftKey) onPrev();
            else onNext();
          }
        }}
        className="h-7 w-full rounded-lg border border-zinc-200 bg-white pl-7 pr-6 text-2xs text-zinc-800 outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
      />
      {value && (
        <button
          type="button"
          aria-label="Очистить поиск"
          data-testid="book-import-search-clear"
          onClick={() => onChange('')}
          className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
    <span
      data-testid="book-import-search-label"
      aria-live="polite"
      className={cn(
        'shrink-0 font-mono text-2xs tabular-nums',
        hasMatches ? 'text-zinc-600 dark:text-zinc-300' : 'text-muted-foreground'
      )}
    >
      {label}
    </span>
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-label="Предыдущее совпадение"
      data-testid="book-import-search-prev"
      disabled={!hasMatches}
      onClick={onPrev}
      className="h-6 w-6 rounded-lg p-0 text-muted-foreground"
    >
      <ChevronUp className="h-3.5 w-3.5" />
    </Button>
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-label="Следующее совпадение"
      data-testid="book-import-search-next"
      disabled={!hasMatches}
      onClick={onNext}
      className="h-6 w-6 rounded-lg p-0 text-muted-foreground"
    >
      <ChevronDown className="h-3.5 w-3.5" />
    </Button>
  </div>
);
