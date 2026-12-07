import React from 'react';
import { Checkbox } from '../ui/checkbox';
import { selectableRowClass } from '../ui/selection';
import { cn } from '@/lib/utils';
import type { PendingIdeas } from '../../hooks/useContinuousGeneration';

/**
 * Выбор идей в паузе прогона — тело карточки монитора.
 *
 * Раньше это был отдельный диалог «Идеи в работу». Теперь тот же выбор живёт
 * внутри монитора: прогон один, и вопрос «что берём в план» — его состояние, а не
 * второе окно поверх окна. Состояние выбора держит монитор (ему же рисовать
 * «Передать N идей» в подвале), панель только показывает список.
 */
export const RunIdeasPanel: React.FC<{
  pending: PendingIdeas;
  selected: string[];
  onToggle: (idea: string) => void;
  passAll: boolean;
  onPassAllChange: (value: boolean) => void;
}> = ({ pending, selected, onToggle, passAll, onPassAllChange }) => (
  <div data-testid="ideas-to-work" className="space-y-2">
    {pending.ideas.map((idea, index) => {
      const checked = selected.includes(idea);
      return (
        <label
          key={idea}
          data-testid="ideas-to-work-item"
          className={cn(selectableRowClass(checked), 'flex cursor-pointer items-start gap-2.5 p-2.5')}
        >
          <Checkbox checked={checked} onCheckedChange={() => onToggle(idea)} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1 space-y-0.5">
            <span className="block font-mono text-2xs text-muted-foreground">#{index + 1}</span>
            <span className="block text-xs leading-snug text-zinc-700 dark:text-zinc-300">{idea}</span>
          </span>
        </label>
      );
    })}

    <label
      data-testid="ideas-to-work-pass-all"
      className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-800/40"
    >
      <Checkbox checked={passAll} onCheckedChange={v => onPassAllChange(v === true)} className="mt-0.5" />
      <span className="min-w-0 space-y-0.5">
        <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
          Передавать в этой генерации все
        </span>
        <span className="block text-2xs leading-snug text-muted-foreground">
          больше не спрашивать до конца прогона — действует только на эту генерацию
        </span>
      </span>
    </label>

    <p className="pt-1 text-2xs leading-snug text-muted-foreground">
      Выбранное запомнится в главе {pending.sourceChapterNumber} как взятое в работу.
    </p>
  </div>
);
