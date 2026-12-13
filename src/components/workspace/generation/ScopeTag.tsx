import React from 'react';
import { cn } from '@/lib/utils';

/**
 * Область действия галочки: на что распространяется решение автора.
 *
 * Раньше все флажки мастера выглядели одинаково, и вопрос «это запомнится?»
 * оставался без ответа: «передавать все идеи» живёт до конца прогона,
 * «спрашивать замечания» пишется в книгу, «пропускать ревизию» — привычка
 * устройства. Три пресета закрывают все случаи; произвольный текст не нужен,
 * иначе чип перестанет читаться как правило.
 */
export type ScopeKind = 'run' | 'book' | 'device';

const SCOPES: Record<ScopeKind, { label: string; title: string; className: string }> = {
  run: {
    label: 'этот прогон',
    title: 'Действует до конца этого прогона — в книгу не записывается',
    className: 'border-primary/25 bg-primary/10 text-primary dark:border-primary/30',
  },
  book: {
    label: 'книга',
    title: 'Запоминается в настройках книги и переживёт перезагрузку',
    className: 'border-zinc-300/70 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200',
  },
  device: {
    label: 'устройство',
    title: 'Привычка этого устройства: следующий прогон откроется с тем же выбором',
    className: 'border-success/25 bg-success/10 text-success dark:border-success/30',
  },
};

/** Чип справа от названия галочки: «этот прогон» / «книга» / «устройство». */
export const ScopeTag: React.FC<{ scope: ScopeKind; className?: string }> = ({
  scope,
  className,
}) => {
  const preset = SCOPES[scope];
  return (
    <span
      data-testid={`generation-scope-${scope}`}
      title={preset.title}
      className={cn(
        'shrink-0 rounded-full border px-1.5 py-px text-2xs font-medium',
        preset.className,
        className
      )}
    >
      {preset.label}
    </span>
  );
};
