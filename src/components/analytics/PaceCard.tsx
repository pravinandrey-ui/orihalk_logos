import React from 'react';
import { Gauge } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ProseMetrics, TempoRow } from '../../utils/textMetrics';
import type { HeatCell } from './useAnalyticsData';
import { PANEL, CARD_TITLE, CARD_HINT, rangeTone } from './analyticsFormat';
import { wordsLabel } from '../../utils/pluralize';

const STATUS_LABEL: Record<TempoRow['status'], string> = {
  below: 'ниже цели',
  'in-range': 'в коридоре',
  above: 'выше цели',
};

/**
 * Темп и ритм — **оценка** по тексту, а не измерение: рядом с каждой полосой
 * стоят сами факты («12.4 слова на предложение»), поэтому цифру можно проверить.
 * Heat-полоса показывает попадание глав в коридор объёма.
 */
export const PaceCard: React.FC<{
  rows: TempoRow[];
  metrics: ProseMetrics;
  heat: HeatCell[];
}> = ({ rows, metrics, heat }) => {
  if (rows.length === 0) {
    return (
      <section data-testid="analytics-pace" className={cn(PANEL, 'p-5')} aria-labelledby="analytics-pace-title">
        <h2 id="analytics-pace-title" className={CARD_TITLE}>
          Темп и ритм
        </h2>
        <p className={cn('mt-1', CARD_HINT)}>
          Текста пока нет: темп считается только по написанным главам.
        </p>
      </section>
    );
  }

  return (
    <section
      data-testid="analytics-pace"
      className={cn(PANEL, 'space-y-3 p-5')}
      aria-labelledby="analytics-pace-title"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="analytics-pace-title" className={cn(CARD_TITLE, 'flex items-center gap-2')}>
          <Gauge className="h-4 w-4 text-primary" />
          Темп и ритм
        </h2>
        <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-2xs font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
          оценка по тексту
        </span>
      </div>

      <ul role="list" className="space-y-2.5">
        {rows.map(row => {
          const tone = rangeTone(row.status);
          return (
            <li key={row.id} className="rounded-xl border border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">{row.label}</span>
                <span className="text-2xs text-muted-foreground tabular-nums">
                  факт {row.fact} · цель {row.target} ·{' '}
                  <span className={tone.text}>{STATUS_LABEL[row.status]}</span>
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                <div
                  className={cn('h-full', tone.bar)}
                  style={{ width: `${Math.min(100, Math.max(6, relativeWidth(row)))}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>

      <div>
        <div className="mb-1 flex items-baseline justify-between">
          <span className="text-2xs font-semibold text-muted-foreground dark:text-muted-foreground">
            Объём по главам
          </span>
          <span className="text-2xs text-muted-foreground">
            слов всего: {metrics.words} · реплик: {Math.round(metrics.dialogueShare * 100)}%
          </span>
        </div>
        <div className="flex gap-1 overflow-x-auto pb-1">
          {heat.map(cell => {
            const tone = rangeTone(cell.status);
            return (
              <div
                key={cell.id}
                title={`${cell.title}: ${wordsLabel(cell.words)}`}
                className={cn('h-8 min-w-3 flex-1 rounded-md', tone.bar)}
              />
            );
          })}
        </div>
        <ul role="list" className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
          {(['in-range', 'below', 'above'] as const).map(status => (
            <li key={status} className="text-2xs text-muted-foreground">
              <span className={cn('mr-1 inline-block h-2 w-2 rounded-full', rangeTone(status).bar)} />
              {status === 'in-range' ? 'в коридоре' : status === 'below' ? 'ниже' : 'выше'}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

/** Доля от цели для полосы: факт/середина цели, ограниченная 100%. */
function relativeWidth(row: TempoRow): number {
  const fact = Number.parseFloat(row.fact.replace('%', ''));
  const target = row.target.split('–').map(Number.parseFloat);
  if (!Number.isFinite(fact) || target.some(value => !Number.isFinite(value))) return 50;
  const middle = (target[0] + target[1]) / 2 || 1;
  return Math.round((fact / middle) * 60);
}
