/**
 * Список наборов глав: строки в стиле Библии (`EntityCrudTab`).
 *
 * Клик по строке только **переключает просмотр** — не запускает и не принимает.
 * Поэтому у разобранного набора нет кнопки запуска: второй вход в то же действие
 * не появляется, а «потратить токены» можно ровно одним способом.
 *
 * Первой строкой стоит **системный** набор «Паспорт книги» (название, жанр,
 * синопсис): без него книга не собирается, и раньше это действие было скрытым
 * финальным шагом. Строка видна всегда; пока наборы глав не разобраны, она
 * честно подписана «ждёт разбора глав».
 *
 * Название набора — из `utils/bookImport/labels.ts`: список, панель и футер
 * называют одно и то же одинаково.
 */
import React from 'react';
import { cn } from '@/lib/utils';
import { SELECTED_SURFACE } from '../../../../ui/selection';
import type { ImportWindow, ImportWindowResult } from '../../../../../types/bookImport';
import {
  META_WINDOW,
  META_WINDOW_DESCRIPTION,
  META_WINDOW_LABEL,
  META_WINDOW_WAITING_LABEL,
  issuesCountLabel,
  windowLabel,
} from '../../../../../utils/bookImport/labels';

type WindowState = 'done' | 'skipped' | 'work' | 'wait' | 'pending';

const STATE_LABELS: Record<WindowState, string> = {
  done: 'готово',
  skipped: 'пропущено',
  work: 'в работе',
  wait: 'ждёт',
  pending: 'ждёт',
};

const STATE_CLASSES: Record<WindowState, string> = {
  done: 'bg-success/10 text-success',
  skipped: 'bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
  work: 'bg-primary/10 text-primary',
  wait: 'bg-primary/10 text-primary',
  pending: 'bg-zinc-100 text-muted-foreground dark:bg-zinc-800/60 dark:text-zinc-400',
};

interface WindowListProps {
  windows: ImportWindow[];
  results: ImportWindowResult[];
  /** Просматриваемый набор или `META_WINDOW`. */
  activeWindow: number;
  /** Набор, который реально ждём: у него идёт приём ответа. */
  pendingIndex: number | null;
  running: boolean;
  /** Все наборы глав разобраны: паспорт книги можно разбирать. */
  metaReady: boolean;
  /** Метаданные уже получены (строка «готово»). */
  metaDone: boolean;
  onFocus: (index: number) => void;
}

export const WindowList: React.FC<WindowListProps> = ({
  windows,
  results,
  activeWindow,
  pendingIndex,
  running,
  metaReady,
  metaDone,
  onFocus,
}) => {
  const byIndex = new Map(results.map(result => [result.index, result]));

  const stateOf = (window: ImportWindow): WindowState => {
    const result = byIndex.get(window.index);
    if (result) return result.skipped ? 'skipped' : 'done';
    if (window.index === pendingIndex) return running ? 'work' : 'wait';
    return 'pending';
  };

  const metaState: WindowState = metaDone
    ? 'done'
    : metaReady
      ? running
        ? 'work'
        : 'wait'
      : 'pending';
  const metaLabel = metaDone
    ? 'готово'
    : metaReady
      ? running
        ? 'в работе'
        : 'ждёт ответ'
      : META_WINDOW_WAITING_LABEL;
  const metaSelected = activeWindow === META_WINDOW;

  return (
    <ol className="space-y-1" data-testid="book-import-windows">
      <li>
        <button
          type="button"
          onClick={() => onFocus(META_WINDOW)}
          data-testid="book-import-window-meta"
          data-state={metaState}
          aria-current={metaSelected ? 'true' : undefined}
          className={cn(
            'flex w-full flex-col gap-1 rounded-xl border px-2.5 py-2 text-left transition-colors',
            metaSelected
              ? cn(SELECTED_SURFACE, 'border-primary/40 dark:border-primary/50')
              : 'border-zinc-200 bg-white/70 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/40 dark:hover:bg-zinc-900/70'
          )}
        >
          <span className="flex w-full items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-2xs font-semibold text-zinc-700 dark:text-zinc-200">
              {META_WINDOW_LABEL}
            </span>
            <span
              className={cn(
                'shrink-0 rounded-full px-1.5 py-0.5 text-2xs font-semibold',
                STATE_CLASSES[metaState]
              )}
            >
              {metaLabel}
            </span>
          </span>
          <span className="min-w-0 text-2xs leading-snug text-muted-foreground">
            {META_WINDOW_DESCRIPTION}
          </span>
        </button>
      </li>

      {windows.map(window => {
        const state = stateOf(window);
        const result = byIndex.get(window.index);
        const issues = result?.issues?.length ?? 0;
        const selected = window.index === activeWindow;
        return (
          <li key={window.index}>
            <button
              type="button"
              onClick={() => onFocus(window.index)}
              data-testid="book-import-window"
              data-state={state}
              aria-current={selected ? 'true' : undefined}
              className={cn(
                'flex w-full flex-col gap-1 rounded-xl border px-2.5 py-2 text-left transition-colors',
                selected
                  ? cn(SELECTED_SURFACE, 'border-primary/40 dark:border-primary/50')
                  : 'border-zinc-200 bg-white/70 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/40 dark:hover:bg-zinc-900/70'
              )}
            >
              <span className="flex w-full items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-2xs font-semibold text-zinc-700 dark:text-zinc-200">
                  {windowLabel(window)}
                </span>
                <span
                  className={cn(
                    'shrink-0 rounded-full px-1.5 py-0.5 text-2xs font-semibold',
                    STATE_CLASSES[state]
                  )}
                >
                  {STATE_LABELS[state]}
                </span>
              </span>
              <span className="flex w-full items-center gap-2 text-2xs text-muted-foreground">
                <span className="font-mono">{window.chars.toLocaleString('ru-RU')} зн.</span>
                {/* Счётчик прижат вправо и не влияет на соседей: разбег по ширине
                    числа («1 замечание» и «12 замечаний») больше не двигает
                    подпись объёма. */}
                {issues > 0 && (
                  <span
                    className="ml-auto shrink-0 text-right tabular-nums text-warning"
                    data-testid="book-import-window-issues"
                  >
                    {issuesCountLabel(issues)}
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
};
