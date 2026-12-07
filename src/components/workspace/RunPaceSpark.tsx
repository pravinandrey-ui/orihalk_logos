import React from 'react';
import { cn } from '@/lib/utils';

/**
 * Спарклайн темпа: символы в секунду за последние две минуты.
 *
 * Полка на нуле — это факт, а не отсутствие данных: модель молчит. Поэтому
 * нулевая точка рисуется на базовой линии, а не пропускается.
 */
export const RunPaceSpark: React.FC<{
  /** История темпа, свежая точка справа. */
  series: number[];
  /** Текущий темп, символов в секунду. */
  perSecond: number;
  className?: string;
}> = ({ series, perSecond, className }) => {
  const width = 96;
  const height = 24;
  const max = Math.max(1, ...series);
  const step = series.length > 1 ? width / (series.length - 1) : width;
  const points = series
    .map((value, index) => {
      const x = index * step;
      const y = height - (value / max) * (height - 2) - 1;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <span
      data-testid="run-pace-spark"
      className={cn('inline-flex items-center gap-1.5', className)}
      title={`Темп: ${perSecond} симв/с за последние 2 минуты`}
    >
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden>
        <line
          x1="0"
          y1={height - 1}
          x2={width}
          y2={height - 1}
          className="stroke-muted"
          strokeWidth="1"
        />
        {series.length > 1 ? (
          <polyline
            points={points}
            fill="none"
            strokeWidth="1.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            className="stroke-primary"
          />
        ) : null}
        {series.length > 0 && series[series.length - 1] === 0 ? (
          <circle cx={width} cy={height - 1} r="1.6" className="fill-warning" />
        ) : null}
      </svg>
      <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
        {perSecond > 0 ? `${perSecond} симв/с` : 'тишина'}
      </span>
    </span>
  );
};
