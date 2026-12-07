import React from 'react';
import { Award } from 'lucide-react';
import type { Book } from '../../types/book';
import type { QualityPoint } from './useAnalyticsData';
import { cn } from '@/lib/utils';
import { PANEL, CARD_TITLE, CARD_HINT } from './analyticsFormat';

/**
 * «Что сработало»: лучшие главы по сводному индексу и условия их прогона
 * (провайдер, модель, канал, промпт). Это зеркало причин: не только «почему
 * просело», но и «почему получилось».
 */
export const SuccessCard: React.FC<{ book: Book; top: QualityPoint[] }> = ({ book, top }) => {
  if (top.length === 0) {
    return (
      <section data-testid="analytics-success" className={cn(PANEL, 'p-5')}>
        <h2 className={CARD_TITLE}>Что сработало</h2>
        <p className={cn('mt-1', CARD_HINT)}>
          Пока нет оценок — успешные главы нечем подтвердить. Запустите «Критика».
        </p>
      </section>
    );
  }

  return (
    <section
      data-testid="analytics-success"
      className={cn(PANEL, 'space-y-2 p-5')}
      aria-labelledby="analytics-success-title"
    >
      <h2 id="analytics-success-title" className={cn(CARD_TITLE, 'flex items-center gap-2')}>
        <Award className="h-4 w-4 text-muted-foreground" />
        Что сработало
      </h2>
      <ul role="list" className="space-y-2">
        {top.map(point => {
          const chapter = book.chapters.find(ch => ch.id === point.id);
          const prose = chapter?.run?.stages.find(stage => stage.kind === 'prose');
          const meta = prose?.meta;
          return (
            <li
              key={point.id}
              className="rounded-xl border border-zinc-200/80 px-3 py-2 dark:border-zinc-800"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  {point.title}
                </span>
                <span className="text-xs font-bold tabular-nums text-success dark:text-success">
                  {point.composite}
                </span>
              </div>
              <p className={cn('mt-1', CARD_HINT)}>
                {meta
                  ? `${meta.provider} · ${meta.model} · канал «${prose?.channel === 'external' ? 'внешний чат' : 'API'}»${meta.promptOverride ? ' · промпт переопределён' : ''}`
                  : 'условия прогона неизвестны: текст писался до телеметрии'}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
