import React from 'react';
import { FastForward } from 'lucide-react';
import { Button } from '../ui/button';
import { DisabledHint } from '../ui/disabled-hint';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { cn } from '@/lib/utils';
import { TOUCH_ROW_H } from './workspaceChrome';

/**
 * «Непрерывная генерация» — иконочная кнопка строки действий.
 *
 * Открывает диалог настроек прогона (размер, паузы, этапы, канал), а не стартует
 * молча: подтверждение размера и `ChapterOverrunDialog` живут в диалоге.
 * На `<md` кнопка скрыта — действие остаётся пунктом меню «…».
 */
export const ContinuousRunButton: React.FC<{
  onClick: () => void;
  /** Остаток до финала — контекст в `title` и тултипе. */
  finaleHint: string | null;
  /**
   * Почему действие недоступно (контур «Я пишу сам»). Подпись честная: не
   * «сломано», а «здесь прогонять нечего» — главу пишет автор.
   */
  disabledReason?: string | null;
}> = ({ onClick, finaleHint, disabledReason }) => {
  const hint = disabledReason ?? finaleHint ?? 'Непрерывная генерация книги';
  const button = (
    <Button
      variant="outline"
      size="sm"
      onClick={onClick}
      disabled={Boolean(disabledReason)}
      aria-label="Непрерывная генерация"
      title={hint}
      data-testid="action-bar-continuous"
      className={cn(
        // Рамка и hover — из варианта `outline`; здесь только геометрия:
        // 28px — высота чипса пайплайна и соседних контролов строки.
        'hidden h-7 w-7 shrink-0 p-0 md:inline-flex',
        TOUCH_ROW_H
      )}
    >
      <FastForward className="h-4 w-4" />
    </Button>
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {disabledReason ? (
          // Причина выключенной кнопки остаётся доступной: обёртка фокусируется,
          // тултип открывается на ней, а сама кнопка честно `disabled`.
          <DisabledHint
            reason={disabledReason}
            testId="action-bar-continuous-reason"
            className="hidden md:inline-flex"
          >
            {button}
          </DisabledHint>
        ) : (
          button
        )}
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-[240px] text-xs leading-relaxed">
        {hint}
      </TooltipContent>
    </Tooltip>
  );
};
