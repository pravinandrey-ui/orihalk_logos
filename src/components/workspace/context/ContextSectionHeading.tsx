import React from 'react';
import { cn } from '@/lib/utils';
import type { ContextSectionMeta } from '../../../data/contextSections';
import { CONTEXT_SECTION_ICONS } from './sectionIcons';

/**
 * Имя открытого раздела — **один** вид в колонке и в листе.
 *
 * Раньше это были две разметки: в колонке — иконка 16px и `text-xs font-semibold`,
 * в листе — иконка 14px и мелкий капс `text-2xs uppercase tracking-wider`. Один
 * факт («что открыто») читался как два разных элемента, и `note` справа
 * переезжал по-разному при правках одной ветки.
 *
 * `note` — короткая сводка из снимка раздела («4 в плане», «2 к ревизии»):
 * цифры `tabular-nums`, чтобы при обновлении не дёргалась ширина.
 */
export const ContextSectionHeading: React.FC<{
  section: ContextSectionMeta;
  note?: string;
  className?: string;
}> = ({ section, note, className }) => {
  const Icon = CONTEXT_SECTION_ICONS[section.id];
  return (
    <div
      data-testid="context-section-heading"
      className={cn('flex min-w-0 items-center gap-2', className)}
    >
      <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">
        {section.label}
      </span>
      {note && (
        <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">{note}</span>
      )}
    </div>
  );
};
