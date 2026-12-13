import React from 'react';
import { LineChart } from 'lucide-react';
import { cn } from '@/lib/utils';
import { QUALITY_OK_THRESHOLD } from '../../utils/bookScorecard';
import type { QualitySummary } from './useAnalyticsData';
import type { RevisionRemarkAgent } from '../../types/revision';
import { acceptanceShare, isNoisyAgent } from '../../utils/revisionUsefulness';
import { PANEL, CARD_TITLE, CARD_HINT } from './analyticsFormat';

const TREND_LABEL: Record<string, string> = {
  better: 'лучше',
  parity: 'паритет',
  worse: 'хуже',
};

const TREND_TONE: Record<string, string> = {
  better: 'text-success dark:text-success',
  parity: 'text-muted-foreground',
  worse: 'text-danger dark:text-danger',
};

const REMARK_AGENT_LABEL: Record<RevisionRemarkAgent, string> = {
  critic: 'Критик',
  beta: 'Бета-читатель',
  plan: 'План главы',
  continuity: 'Непрерывность',
};

const CHOICE_LABEL: Record<string, string> = {
  original: 'Оставлен оригинал',
  revision: 'Ревизия целиком',
  selected: 'Выборочные патчи',
  undecided: 'Без решения',
};

/**
 * Качество по главам: спарклайн сводного индекса, тренд «до/после ревизии» и
 * таблица глав ниже порога. Метрика — оценка Критика 0..100, не накал арки.
 */
export const QualityCard: React.FC<{ quality: QualitySummary }> = ({ quality }) => {
  if (quality.points.length === 0) {
    return (
      <section
        data-testid="analytics-quality"
        className={cn(PANEL, 'p-5')}
        aria-labelledby="analytics-quality-title"
      >
        <h2 id="analytics-quality-title" className={CARD_TITLE}>
          Качество по главам
        </h2>
        <p className={cn('mt-1', CARD_HINT)}>
          Оценок анализа нет: запустите «Критика» по главам — тогда здесь появится тренд и
          «до/после ревизии».
        </p>
      </section>
    );
  }

  const width = 320;
  const height = 64;
  const step = quality.points.length > 1 ? width / (quality.points.length - 1) : 0;
  const path = quality.points
    .map((point, index) => {
      const x = quality.points.length > 1 ? index * step : width / 2;
      const y = height - (Math.min(100, Math.max(0, point.composite)) / 100) * height;
      return `${index === 0 ? 'M' : 'L'} ${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <section
      data-testid="analytics-quality"
      className={cn(PANEL, 'space-y-3 p-5')}
      aria-labelledby="analytics-quality-title"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="analytics-quality-title" className={cn(CARD_TITLE, 'flex items-center gap-2')}>
          <LineChart className="h-4 w-4 text-primary" />
          Качество по главам
        </h2>
        <span className="text-2xs text-muted-foreground tabular-nums">
          средняя {quality.average} из 100 · порог {QUALITY_OK_THRESHOLD}
          {quality.trend && (
            <>
              {' · тренд: '}
              <span className={TREND_TONE[quality.trend]}>{TREND_LABEL[quality.trend]}</span>
            </>
          )}
        </span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-950/40">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-16 w-full min-w-[280px]">
          <path
            d={path}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-primary"
          />
        </svg>
      </div>

      {quality.revisionPairs.length > 0 && (
        <div>
          <div className="mb-1 text-2xs font-semibold text-muted-foreground dark:text-muted-foreground">
            До/после ревизии
          </div>
          <ul role="list" className="space-y-1">
            {quality.revisionPairs.slice(0, 5).map(pair => (
              <li key={pair.id} className="flex items-baseline justify-between gap-2 text-2xs">
                <span className="truncate text-zinc-700 dark:text-zinc-300">Глава {pair.number}</span>
                <span className="tabular-nums text-muted-foreground">
                  {pair.before} → {pair.after} ·{' '}
                  <span className={TREND_TONE[pair.verdict]}>{TREND_LABEL[pair.verdict]}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {quality.remarkUsefulness.length > 0 && (
        <div>
          <div className="mb-1 text-2xs font-semibold text-muted-foreground dark:text-muted-foreground">
            Польза замечаний
          </div>
          <ul role="list" className="space-y-1">
            {quality.remarkUsefulness.map(item => {
              const share = Math.round((acceptanceShare(item) ?? 0) * 100);
              const noisy = isNoisyAgent(item);
              return (
                <li key={item.agentId} className="flex items-baseline justify-between gap-2 text-2xs">
                  <span className="truncate text-zinc-700 dark:text-zinc-300">
                    {REMARK_AGENT_LABEL[item.agentId]}
                  </span>
                  <span
                    className={cn(
                      'tabular-nums',
                      noisy ? 'text-warning dark:text-warning' : 'text-muted-foreground'
                    )}
                  >
                    {item.accepted} из {item.offered} ({share}%)
                    {noisy ? ' · шумно' : ''}
                  </span>
                </li>
              );
            })}
          </ul>
          {quality.remarkUsefulness.some(item => isNoisyAgent(item)) && (
            <p className="mt-1 text-2xs leading-snug text-warning dark:text-warning">
              Агент часто даёт непринятые замечания — ослабьте или отключите его этап.
            </p>
          )}
        </div>
      )}

      {quality.choiceCounts.original +
        quality.choiceCounts.revision +
        quality.choiceCounts.selected +
        quality.choiceCounts.undecided >
        0 && (
        <div className="text-2xs text-muted-foreground">
          Выбор после ревизии: оригинал {quality.choiceCounts.original} · ревизия{' '}
          {quality.choiceCounts.revision} · выборочно {quality.choiceCounts.selected}
          {quality.choiceCounts.undecided > 0
            ? ` · без решения ${quality.choiceCounts.undecided}`
            : ''}
        </div>
      )}

      {quality.revisionExperiment.length > 0 && (
        <div>
          <div className="mb-1 text-2xs font-semibold text-muted-foreground dark:text-muted-foreground">
            Эксперимент A/B/C
          </div>
          <ul role="list" className="space-y-1">
            {quality.revisionExperiment.map(item => (
              <li key={item.choice} className="flex items-baseline justify-between gap-2 text-2xs">
                <span className="truncate text-zinc-700 dark:text-zinc-300">
                  {CHOICE_LABEL[item.choice] ?? item.choice}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {item.count} глав
                  {item.avgDelta !== null
                    ? ` · Δ ${item.avgDelta >= 0 ? '+' : ''}${item.avgDelta}`
                    : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {quality.below.length > 0 && (
        <div>
          <div className="mb-1 text-2xs font-semibold text-muted-foreground dark:text-muted-foreground">
            Главы ниже порога
          </div>
          <ul role="list" className="space-y-1">
            {quality.below.map(point => (
              <li key={point.id} className="flex items-baseline justify-between gap-2 text-2xs">
                <span className="truncate text-zinc-700 dark:text-zinc-300">{point.title}</span>
                <span className="tabular-nums text-warning dark:text-warning">{point.composite}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};
