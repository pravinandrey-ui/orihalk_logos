import React from 'react';
import { cn } from '@/lib/utils';
import { PANEL } from './analyticsFormat';

/**
 * «Достоверность и ограничения» — 2–4 строки честности о самих метриках.
 *
 * Это не ошибка и не предупреждение, поэтому без иконок-восклицаний и без
 * цветов тревоги: `text-xs`, приглушённый цвет.
 */
export const LimitationsNote: React.FC<{ lines: string[] }> = ({ lines }) => (
  <section
    data-testid="analytics-limitations"
    className={cn(PANEL, 'p-5')}
    aria-labelledby="analytics-limitations-title"
  >
    <h2 id="analytics-limitations-title" className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
      Достоверность и ограничения
    </h2>
    <ul role="list" className="mt-2 space-y-1.5">
      {lines.map(line => (
        <li key={line} className="text-xs leading-relaxed text-muted-foreground">
          {line}
        </li>
      ))}
    </ul>
  </section>
);
