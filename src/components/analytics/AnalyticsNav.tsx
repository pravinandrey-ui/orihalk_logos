import React from 'react';
import { cn } from '@/lib/utils';
import { ANALYTICS, COST, STYLE, WARNING } from '../icons/semantics';
import type { AnalyticsSectionId, AnalyticsSectionMeta } from '../../data/analyticsSections';

const ICONS: Record<AnalyticsSectionId, React.ComponentType<{ className?: string }>> = {
  overview: ANALYTICS,
  notifications: WARNING,
  quality: STYLE,
  spend: COST,
};

interface AnalyticsNavProps {
  active: AnalyticsSectionId;
  onSelect: (section: AnalyticsSectionId) => void;
  sections: AnalyticsSectionMeta[];
}

/**
 * Навигатор раздела «Разбор»: на узком экране — сетка плиток, на широком —
 * вертикальная колонка, как в «Мире» и «Настройках». Показывается только один
 * активный раздел, поэтому длинная «портянка» исчезает.
 */
export const AnalyticsNav: React.FC<AnalyticsNavProps> = ({ active, onSelect, sections }) => (
  <nav
    aria-label="Разделы разбора"
    data-testid="analytics-nav"
    className="grid min-w-0 grid-cols-2 gap-1.5 sm:grid-cols-4 xl:sticky xl:top-4 xl:flex xl:w-[216px] xl:shrink-0 xl:flex-col xl:gap-1"
  >
    {sections.map(section => {
      const Icon = ICONS[section.id];
      const isActive = section.id === active;
      return (
        <button
          key={section.id}
          type="button"
          data-testid={`analytics-nav-${section.id}`}
          aria-current={isActive ? 'page' : undefined}
          onClick={() => onSelect(section.id)}
          title={section.hint}
          className={cn(
            'flex min-w-0 items-start gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-medium transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
            isActive
              ? 'border-primary/30 bg-zinc-50 text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-zinc-100'
              : 'border-transparent text-muted-foreground hover:bg-zinc-50 hover:text-zinc-900 dark:hover:bg-zinc-900/60 dark:hover:text-zinc-100'
          )}
        >
          <Icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', isActive ? 'text-primary' : '')} />
          <span className="line-clamp-2 min-w-0 break-words leading-snug">{section.label}</span>
        </button>
      );
    })}
  </nav>
);
