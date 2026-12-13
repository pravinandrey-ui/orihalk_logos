import React from 'react';
import { cn } from '@/lib/utils';

/**
 * Двухслойное кольцо прогресса прогона.
 *
 * Внешнее кольцо — главы (`done/total`), внутреннее — этапы текущей главы
 * (`stepIndex/stepTotal`). Две шкалы в одном месте: «сколько осталось» и «как
 * идёт прямо сейчас» — на это раньше отвечали две разные полосы в разных
 * местах, и одно приходилось искать.
 *
 * Токены только существующие (`primary` — идёт, `success` — готово): градиентов
 * нет (`docs/DESIGN_SYSTEM.md`).
 */

const OUTER_RADIUS = 16;
const INNER_RADIUS = 10;

function ringGeometry(radius: number) {
  const circumference = 2 * Math.PI * radius;
  return { circumference };
}

/** Доля выполнения, ограниченная [0, 1]: прогон может перевыполнить план. */
function ratio(done: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.min(1, Math.max(0, done / total));
}

export const RunProgressRing: React.FC<{
  /** Глав с завершённым таймлайном. */
  done: number;
  /** Сколько глав в прогоне. */
  total: number;
  /** Номер активного этапа главы (1-based). */
  stepIndex: number;
  /** Сколько этапов в главе. */
  stepTotal: number;
  /** Сторона в пикселях. */
  size?: number;
  /** Подпись для скринридера: визуальное кольцо без неё — просто круг. */
  label?: string;
  className?: string;
  testId?: string;
}> = ({ done, total, stepIndex, stepTotal, size = 28, label, className, testId }) => {
  const outer = ringGeometry(OUTER_RADIUS);
  const inner = ringGeometry(INNER_RADIUS);
  const chaptersRatio = ratio(done, total);
  const stepsRatio = ratio(stepIndex, stepTotal);
  const complete = total > 0 && done >= total;
  const description = label ?? `Главы ${done} из ${total}, этап ${stepIndex} из ${stepTotal}`;

  return (
    <span
      data-testid={testId ?? 'run-progress-ring'}
      role="img"
      aria-label={description}
      className={cn('inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden className="-rotate-90">
        <circle
          cx="20"
          cy="20"
          r={OUTER_RADIUS}
          fill="none"
          strokeWidth="3.5"
          className="stroke-muted"
        />
        <circle
          cx="20"
          cy="20"
          r={OUTER_RADIUS}
          fill="none"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={`${outer.circumference * chaptersRatio} ${outer.circumference}`}
          className={cn(
            'transition-[stroke-dasharray] duration-500',
            complete ? 'stroke-success' : 'stroke-primary'
          )}
        />
        <circle
          cx="20"
          cy="20"
          r={INNER_RADIUS}
          fill="none"
          strokeWidth="2.5"
          className="stroke-muted/70"
        />
        <circle
          cx="20"
          cy="20"
          r={INNER_RADIUS}
          fill="none"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={`${inner.circumference * stepsRatio} ${inner.circumference}`}
          className="stroke-primary/70 transition-[stroke-dasharray] duration-300"
        />
      </svg>
    </span>
  );
};
