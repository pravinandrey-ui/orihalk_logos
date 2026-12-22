import React from 'react';
import { Clock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CounterPicker } from './CounterPicker';
import { WORKSPACE_BOTTOM_ROW } from './workspaceChrome';
import type { Volume } from '../../utils/volumeCounters';

/**
 * Нижняя служебная строка редактора: счётчики объёма и время чтения.
 *
 * Высота и граница — общий инвариант трёх колонок (`WORKSPACE_BOTTOM_ROW`),
 * поэтому линия проходит сквозь дерево глав, редактор и панель контекста. На
 * телефоне строка по умолчанию не рендерится целиком вместе с границей: это
 * шум, а не данные (Настройки → Интерфейс → Редактор).
 */
export const ChapterMetaRow: React.FC<{ volume: Volume; todayText?: string }> = ({
  volume,
  todayText,
}) => {
  const readTimeMinutes = Math.max(1, Math.round(volume.words / 200));

  return (
    <footer
      data-testid="chapter-meta-row"
      className={cn(
        'flex shrink-0 items-center justify-between gap-3 border-t border-zinc-200/80 px-4 text-2xs text-muted-foreground dark:border-zinc-800/80',
        WORKSPACE_BOTTOM_ROW
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <CounterPicker volume={volume} className="min-w-0" />
        {todayText && (
          <span
            data-testid="today-written-meta"
            className="shrink-0 tabular-nums text-muted-foreground"
            title="Чистый прирост объёма книги за сегодня"
          >
            сегодня {todayText}
          </span>
        )}
      </div>
      <span className="flex shrink-0 items-center gap-1.5">
        <Clock className="h-3.5 w-3.5" />~{readTimeMinutes} мин. чтения
      </span>
    </footer>
  );
};
