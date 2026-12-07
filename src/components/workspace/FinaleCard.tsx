import React from 'react';
import type { Book } from '../../types/book';
import { FINALE_MODE_LABELS } from '../../types/finale';
import {
  assessFinaleApproach,
  assessFinaleDistance,
  formatFinaleDistance,
  isClosedLine,
  isMainLine,
  resolveFinaleConfig,
} from '../../utils/finaleControl';
import { chaptersGenitive, mainArcsLabel } from '../../utils/pluralize';
import { Button } from '../ui/button';
import { cn } from '@/lib/utils';
import { FlagTriangleRight, Sparkles } from 'lucide-react';

interface FinaleCardProps {
  book: Book;
  /** Открыть существующий диалог финализации (режим → план → аудит). */
  onOpenFinale?: () => void;
}

/**
 * Карточка «Арки и финал» в панели «Контекст».
 *
 * Read-only срез книги на уровне всего произведения: сколько сюжетных линий
 * закрыто, в каком режиме задуман финал и сколько основных арок ещё открыто.
 * Действие одно — открыть существующий `FinaleDialog`; планирование и аудит
 * остаются там, карточка их не дублирует.
 *
 * Заголовок живёт в шапке `CollapsibleSection`: секция сворачивается и помнит
 * это на устройстве, а пометка режима стоит справа от шеврона.
 */
export const FinaleCard: React.FC<FinaleCardProps> = ({ book, onOpenFinale }) => {
  const lines = book.entities?.plotLines ?? [];
  const total = lines.length;
  const closed = lines.filter(isClosedLine).length;
  const openMain = lines.filter(line => !isClosedLine(line) && isMainLine(line)).length;
  const config = resolveFinaleConfig(book);
  const planned = Boolean(book.finaleConfig?.mode);
  const percent = total === 0 ? 0 : Math.round((closed / total) * 100);
  const allClosed = total > 0 && closed === total;
  // Сквозной счётчик «до финала N глав»: виден с самого начала книги и не
  // зависит от того, заведены ли сюжетные линии.
  const distance = assessFinaleDistance(book);
  const distancePercent =
    distance.target === 0
      ? 0
      : Math.min(100, Math.round((distance.written / distance.target) * 100));
  const overrun = distance.written > distance.target;
  // Ранняя фаза (~70% книги): мягкий сигнал «пора вшить закрытия». Прогон она
  // не останавливает — расписание закрытий просто попадает в промпты.
  const lastWritten = [...book.chapters]
    .filter(chapter => (chapter.content || '').trim().length > 0)
    .sort((a, b) => b.number - a.number)[0];
  const earlySignal = lastWritten ? assessFinaleApproach(book, lastWritten.number).early : false;

  return (
    <div data-testid="finale-card" className="space-y-2.5">
      {/* Режим финала — единственная «настройка» раздела, поэтому стоит первой
          строкой: по нему видно, чем книга закончится. */}
        {planned && (
          <span
            data-testid="finale-card-mode"
            className={cn(
              'inline-block rounded-full px-2 py-0.5 text-2xs font-medium',
              allClosed
                ? 'bg-success/10 text-success dark:bg-success/15 dark:text-success'
                : 'bg-warning/10 text-warning dark:bg-warning/15 dark:text-warning'
            )}
          >
            {FINALE_MODE_LABELS[config.mode]}
          </span>
        )}
          {/* Движение к финалу по главам: первая строка карточки, всегда на экране */}
          <div
            data-testid="finale-card-distance"
            className="rounded-2xl border border-zinc-200/80 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900/60"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
              <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                Главы:{' '}
                <span className="tabular-nums">
                  {distance.written} из {distance.target}
                </span>
              </span>
              <span
                className={cn(
                  'text-2xs font-medium tabular-nums',
                  distance.reached ? 'text-success dark:text-success' : 'text-muted-foreground'
                )}
              >
                {formatFinaleDistance(distance)}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
              <div
                className={cn('h-full rounded-full', distance.reached ? 'bg-success' : 'bg-primary')}
                style={{ width: `${distancePercent}%` }}
              />
            </div>
            {overrun && (
              <p className="mt-1.5 text-2xs leading-snug text-warning dark:text-warning">
                Написано больше цели — увеличьте цель книги, чтобы закрыть её финалом.
              </p>
            )}
          </div>

          {earlySignal && (
            <div
              data-testid="finale-card-early"
              className="rounded-2xl border border-warning/25 bg-warning/10 p-3 text-2xs leading-snug text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning"
            >
              <span className="font-semibold">Пора вшить закрытия.</span> Написано{' '}
              {distance.written} из {distance.target} {chaptersGenitive(distance.target)}, открыто{' '}
              {mainArcsLabel(openMain)}. План завершения назначит, какая глава закроет какую линию;
              прогон при этом не останавливается.
            </div>
          )}

          {total === 0 ? (
            <p className="rounded-2xl bg-zinc-50 p-3 text-xs leading-relaxed text-muted-foreground dark:bg-zinc-800/40">
              Сюжетные линии ещё не заведены. Финал планируется по главам и замыслу — можно закрыть
              арки вручную или доверить это финализатору.
            </p>
          ) : (
            <div className="rounded-2xl border border-zinc-200/80 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900/60">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                  Закрыто {closed} из {total}
                </span>
                <span
                  className={cn(
                    'font-mono text-2xs font-semibold',
                    allClosed ? 'text-success dark:text-success' : 'text-muted-foreground'
                  )}
                >
                  {percent}%
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                <div
                  className={cn('h-full rounded-full', allClosed ? 'bg-success' : 'bg-warning')}
                  style={{ width: `${percent}%` }}
                />
              </div>
              <p className="mt-1.5 text-2xs leading-snug text-muted-foreground">
                {openMain === 0
                  ? allClosed
                    ? 'Все линии закрыты — финал можно считать готовым.'
                    : 'Открытых основных арок нет: остались второстепенные линии.'
                  : `Открытых основных арок: ${openMain}.`}
              </p>
            </div>
          )}

          {onOpenFinale && (
            <Button
              size="sm"
              variant={planned ? 'outline' : 'default'}
              onClick={onOpenFinale}
              data-testid="finale-card-open"
              className={cn(
                'h-8 w-full gap-1.5 rounded-xl text-xs',
                planned
                  ? 'border-zinc-200 dark:border-zinc-800'
                  : 'bg-primary font-semibold text-primary-foreground hover:bg-primary/90'
              )}
            >
              {planned ? (
                <>
                  <FlagTriangleRight className="h-3.5 w-3.5 text-primary" />
                  Финал…
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  Спланировать финал
                </>
              )}
            </Button>
          )}
    </div>
  );
};
