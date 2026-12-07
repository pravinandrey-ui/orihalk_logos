import React from 'react';
import { Flag } from 'lucide-react';
import { formatFinaleDistance } from '../../utils/finaleControl';
import type { FinaleDistance } from '../../utils/finaleControl';

interface Props {
  distance: FinaleDistance;
  /** Глава, с которой стартует прогон (поле «Начать с главы»). */
  startChapterNumber: number;
  /** Первая глава без текста — дефолт старта. */
  frontierChapterNumber: number;
  /**
   * Прогон начинается **раньше** фронтира, то есть с уже написанной главы.
   * Сравнение строгое: старт ровно на фронтире — это пустая глава, и говорить
   * про неё «уже написана» нельзя (при «дырке» в середине так и было).
   */
  startsBeforeFrontier: boolean;
}

/**
 * «Движение к финалу» в мастере запуска: сколько глав отделяет книгу от
 * развязки. Вынесено из `ContinuousGeneration`, чтобы диалог не рос.
 */
export const GenerationFinaleRoad: React.FC<Props> = ({
  distance,
  startChapterNumber,
  frontierChapterNumber,
  startsBeforeFrontier,
}) => (
  <div
    data-testid="generation-finale-road"
    className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/60"
  >
    <div className="flex items-start gap-2">
      <Flag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
      <div className="min-w-0 space-y-1">
        <p className="text-xs font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">
          {formatFinaleDistance(distance)}
          <span className="font-normal tabular-nums text-muted-foreground">
            {' · '}написано {distance.written} из {distance.target}
          </span>
        </p>
        {startsBeforeFrontier && (
          <p
            data-testid="generation-start-warning"
            className="text-2xs leading-snug text-warning dark:text-warning"
          >
            Глава {startChapterNumber} уже написана: прогон пересоберёт план и прогонит анализ по
            готовому тексту.
          </p>
        )}
        {!startsBeforeFrontier && frontierChapterNumber > 1 && (
          <p className="text-2xs leading-snug text-muted-foreground">
            Прогон начнётся с главы {frontierChapterNumber} — первой без текста; написанное
            раньше останется как есть.
          </p>
        )}
      </div>
    </div>
  </div>
);
