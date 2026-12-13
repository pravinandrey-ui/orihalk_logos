import React from 'react';
import { Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PANEL, CARD_TITLE, CARD_HINT } from './analyticsFormat';
import { chaptersLabel } from '../../utils/pluralize';

const WIDTH = 700;
const HEIGHT = 220;
const PAD_X = 40;
const PAD_Y = 30;

/**
 * Арка накала по главам.
 *
 * Читает `Chapter.emotionalScore` (−5…+5) — провенанс накала из «Мира», а не
 * оценку критика (`ChapterAnalysis.emotional`, 0..100). Второй ряд столбиков —
 * производная (Δ накала): плато из 3+ глав с одинаковым накалом подсвечивается.
 */
export const EmotionalArcChart: React.FC<{
  points: Array<{ number: number; title: string; score: number }>;
  plateau: number;
}> = ({ points, plateau }) => {
  const maxAbs = points.reduce((max, point) => Math.max(max, Math.abs(point.score)), 0);
  const domain = maxAbs <= 2 ? 2 : 5;
  const zeroY = HEIGHT - PAD_Y - 0.5 * (HEIGHT - 2 * PAD_Y);

  const coords = points.map((point, index) => {
    const x =
      points.length <= 1
        ? WIDTH / 2
        : PAD_X + (index / (points.length - 1)) * (WIDTH - 2 * PAD_X);
    const normalized = (point.score + domain) / (2 * domain);
    const y = HEIGHT - PAD_Y - normalized * (HEIGHT - 2 * PAD_Y);
    return { ...point, x, y };
  });
  const pathData = coords.length > 0 ? `M ${coords.map(p => `${p.x},${p.y}`).join(' L ')}` : '';
  const deltas = points.slice(1).map((point, index) => point.score - points[index].score);
  const maxDelta = deltas.reduce((max, delta) => Math.max(max, Math.abs(delta)), 1);

  return (
    <section
      data-testid="analytics-arc"
      className={cn(PANEL, 'space-y-3 p-5')}
      aria-labelledby="analytics-arc-title"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="analytics-arc-title" className={cn(CARD_TITLE, 'flex items-center gap-2')}>
          <Sparkles className="h-4 w-4 text-primary" />
          Арка накала
        </h2>
        <span className={CARD_HINT}>
          шкала −{domain}…+{domain} (провенанс накала из «Мира», не оценка критика)
        </span>
      </div>

      {points.length === 0 ? (
        <p className={CARD_HINT}>
          Накал ещё не размечен: запустите «Мир» по главам — он пишет эмоциональный балл.
        </p>
      ) : (
        <div className="w-full overflow-x-auto rounded-2xl border border-zinc-100 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-950/40">
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-56 w-full min-w-[420px] select-none">
            <line
              x1={PAD_X}
              y1={zeroY}
              x2={WIDTH - PAD_X}
              y2={zeroY}
              stroke="currentColor"
              strokeDasharray="4 4"
              className="text-zinc-300 dark:text-zinc-700"
              strokeWidth="1.5"
            />
            {coords.length > 1 && (
              <path
                d={pathData}
                fill="none"
                stroke="currentColor"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-primary"
              />
            )}
            {coords.map(point => (
              <g key={`${point.number}-${point.x}`}>
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={5}
                  stroke="currentColor"
                  strokeWidth="2.5"
                  className={cn(
                    point.score > 0
                      ? 'fill-success text-white dark:text-zinc-900'
                      : point.score < 0
                        ? 'fill-danger text-white dark:text-zinc-900'
                        : 'fill-primary text-white dark:text-zinc-900'
                  )}
                />
                <text
                  x={point.x}
                  y={HEIGHT - 8}
                  textAnchor="middle"
                  className="fill-zinc-500 text-2xs font-medium"
                >
                  Гл. {point.number}
                </text>
                <text
                  x={point.x}
                  y={point.y - 10}
                  textAnchor="middle"
                  className={cn(
                    'text-2xs font-bold',
                    point.score > 0
                      ? 'fill-success'
                      : point.score < 0
                        ? 'fill-danger'
                        : 'fill-primary'
                  )}
                >
                  {point.score > 0 ? `+${point.score}` : point.score}
                </text>
              </g>
            ))}
          </svg>
        </div>
      )}

      {deltas.length > 0 && (
        <div>
          <div className="mb-1 text-2xs font-semibold text-muted-foreground dark:text-muted-foreground">
            Δ накала между главами
          </div>
          <div className="flex min-h-10 items-end gap-1 overflow-x-auto">
            {deltas.map((delta, index) => (
              <div key={index} className="flex min-w-2.5 flex-1 flex-col items-center gap-1">
                <div
                  title={`Δ ${delta > 0 ? '+' : ''}${delta}`}
                  className={cn(
                    'w-full rounded-t-sm',
                    delta > 0 ? 'bg-success' : delta < 0 ? 'bg-danger' : 'bg-zinc-300 dark:bg-zinc-700'
                  )}
                  style={{ height: `${Math.max(3, (Math.abs(delta) / maxDelta) * 32)}px` }}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {plateau >= 3 && (
        <p className="text-2xs text-warning dark:text-warning">
          Плато: {chaptersLabel(plateau)} подряд с одинаковым накалом — читателю не за что
          зацепиться.
        </p>
      )}
    </section>
  );
};
