import React from 'react';
import { cn } from '@/lib/utils';
import { CONFIRM } from '../icons/uiGlyphs';
import {
  BOOKS_IMPORT_COLLISIONS_HINT,
  BOOKS_IMPORT_COLLISIONS_TITLE,
  BOOKS_IMPORT_STRATEGIES,
} from './transferConstants';
import type { BooksImportCollision } from '../../utils/booksImportCollisions';
import type { BooksImportCollisionStrategy } from '../../utils/workspaceTransfer';

interface BooksImportCollisionsProps {
  /** Книги из файла, которые уже есть в библиотеке. */
  collisions: BooksImportCollision[];
  strategy: BooksImportCollisionStrategy;
  onChange: (strategy: BooksImportCollisionStrategy) => void;
}

/**
 * Шаг «что нашли в файле»: совпадения с библиотекой и стратегия импорта.
 *
 * Показывается только для набора книг и только при совпадениях — иначе блок был
 * бы шумом в шаге, где решать нечего. «Обновить» описано словами: это
 * разрушающая операция, и автор должен видеть, что именно перезапишется.
 */
export const BooksImportCollisions: React.FC<BooksImportCollisionsProps> = ({
  collisions,
  strategy,
  onChange,
}) => (
  <div
    data-testid="books-import-collisions"
    className="space-y-2.5 rounded-2xl border border-warning/25 bg-warning/10 p-3 dark:border-warning/30 dark:bg-warning/15"
  >
    <div className="space-y-0.5">
      <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">
        {BOOKS_IMPORT_COLLISIONS_TITLE}
      </div>
      <p className="text-2xs leading-snug text-muted-foreground">{BOOKS_IMPORT_COLLISIONS_HINT}</p>
    </div>

    <ul className="space-y-1">
      {collisions.map(item => (
        <li
          key={`${item.match}:${item.incomingId}`}
          className="flex flex-wrap items-baseline gap-1.5 rounded-xl bg-white/60 px-2.5 py-1.5 text-2xs leading-snug dark:bg-zinc-900/40"
        >
          <span className="font-semibold text-zinc-800 dark:text-zinc-100">«{item.title}»</span>
          <span className="text-muted-foreground">
            {item.match === 'id'
              ? '— уже есть (та же книга)'
              : '— уже есть в библиотеке (совпало название)'}
          </span>
        </li>
      ))}
    </ul>

    <div className="grid gap-2 sm:grid-cols-2">
      {BOOKS_IMPORT_STRATEGIES.map(option => {
        const active = strategy === option.id;
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            aria-pressed={active}
            data-testid={`books-import-strategy-${option.id}`}
            className={cn(
              'rounded-2xl border p-2.5 text-left transition-colors',
              active
                ? 'border-primary/40 bg-primary/10 dark:border-primary/30 dark:bg-primary/15'
                : 'border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800'
            )}
          >
            <span className="flex items-center gap-1.5 text-2xs font-semibold text-zinc-800 dark:text-zinc-100">
              {active ? (
                <CONFIRM className="h-3 w-3 shrink-0 text-primary" />
              ) : (
                <span className="h-3 w-3 shrink-0" />
              )}
              {option.label}
            </span>
            <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">
              {option.hint}
            </span>
          </button>
        );
      })}
    </div>
  </div>
);
