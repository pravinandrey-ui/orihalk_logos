import React from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { SUCCESS } from '../icons/semantics';
import { chapterDoneLabel, chapterDoneHint } from './pipelineStageLabel';

interface ChapterDoneChipProps {
  doneCount: number;
  totalCount: number;
}

/**
 * Статус-чипс «Глава завершена» — место главной кнопки, когда закрыты все
 * выполняемые этапы главы.
 *
 * Это **не кнопка**: запускать нечего, и строка не должна предлагать «Запустить
 * «План»» на готовой главе (пока правило «текущий этап» возвращало первый этап,
 * она это делала). Перезапуск закрытого этапа — осознанный выбор автора: чипсы
 * и «▾» остаются навигацией, а запуск спрашивает подтверждение
 * (`stageRerunConfirm`).
 *
 * Высота и тон — как у выполненных чипсов (`h-7`, `bg-success/10`): строка 48px
 * читается одним рядом, а не «кнопка + подпись».
 */
export const ChapterDoneChip: React.FC<ChapterDoneChipProps> = ({ doneCount, totalCount }) => {
  const Icon = SUCCESS;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="status"
          data-testid="action-bar-chapter-done"
          title={chapterDoneHint()}
          className="flex h-7 shrink-0 items-center gap-1 rounded-lg bg-success/10 px-2 text-2xs font-semibold text-success dark:bg-success/15 dark:text-success"
        >
          <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="whitespace-nowrap phone:hidden">
            {chapterDoneLabel(doneCount, totalCount)}
          </span>
          <span className="hidden whitespace-nowrap phone:inline">
            {doneCount}/{totalCount}
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-[280px] text-xs leading-relaxed">
        <span className="block font-semibold">Глава завершена</span>
        <span className="mt-1 block text-2xs text-muted-foreground">{chapterDoneHint()}</span>
      </TooltipContent>
    </Tooltip>
  );
};
