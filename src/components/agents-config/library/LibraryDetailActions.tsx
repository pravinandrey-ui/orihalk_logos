import React from 'react';
import { cn } from '@/lib/utils';
import { Button } from '../../ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip';
import {
  LIBRARY_ACTION_ORDER,
  LIBRARY_ROW_ACTIONS,
  TONE_CLASS,
  type LibraryRowAction,
} from './libraryActions';

/**
 * Действия записи — **в панели описания**, одной переносимой строкой под
 * содержимым (`border-t`).
 *
 * Почему в панели, а не в строке: строка списка отвечает «что здесь есть», и
 * иконки 28×28 в ней делали из опознания кнопочную панель. В панели у действия
 * есть подпись, реестр задаёт порядок и тон, а на телефоне (панель раскрывается
 * под строкой) действие достигается обычным тапом по записи.
 *
 * Иконки и подписи приходят из реестра `LIBRARY_ROW_ACTIONS`: подпись «Скрыть» /
 * «Показать» и иконку `Eye`/`EyeOff` вызывающий код передаёт сам — это состояние,
 * а не смысл действия. `data-testid` сохраняется (контракт e2e).
 */
export const LibraryDetailActions: React.FC<{
  actions: LibraryRowAction[];
  /** Дополнительные классы контейнера (например, верхний отступ тела панели). */
  className?: string;
}> = ({ actions, className }) => {
  if (actions.length === 0) return null;

  const ordered = [...actions].sort(
    (a, b) => LIBRARY_ACTION_ORDER.indexOf(a.id) - LIBRARY_ACTION_ORDER.indexOf(b.id)
  );

  return (
    <div
      data-testid="library-detail-actions"
      className={cn(
        'flex flex-wrap items-center gap-1.5 border-t border-zinc-200/80 pt-2 dark:border-zinc-800',
        className
      )}
    >
      {ordered.map(action => {
        const meta = LIBRARY_ROW_ACTIONS[action.id];
        const Icon = action.icon ?? meta.icon;
        const label = action.label ?? meta.label;
        const hint = action.hint ?? meta.hint;
        return (
          <Tooltip key={action.id}>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                aria-label={label}
                aria-pressed={action.pressed}
                data-testid={action.testId}
                disabled={action.disabled}
                onClick={action.onClick}
                className={cn('h-7 gap-1 rounded-lg px-2 text-2xs', TONE_CLASS[meta.tone])}
              >
                <Icon className={cn('h-3.5 w-3.5', action.iconClassName)} />
                {label}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-[220px] text-xs">
              {/* Причина недоступности важнее штатной подсказки: иначе выключенная
                  кнопка не объясняет, что нужно сделать. */}
              {hint}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
};
