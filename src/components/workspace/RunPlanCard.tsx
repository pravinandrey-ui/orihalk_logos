import React, { useEffect, useState } from 'react';
import { Pencil, RotateCcw, Square } from 'lucide-react';
import { Button } from '../ui/button';
import { ideasLabel } from '../../utils/pluralize';
import type { PendingPlan } from '../../hooks/continuousPauses';

/**
 * Карточка паузы «план главы готов».
 *
 * План — редактируемое поле, а не справка: правка уходит в книгу тем же
 * `updateChapterPlan`, что и ответ этапа, и только потом пишется текст.
 * «Пересобрать план» — честный повтор этапа: он стоит токенов, поэтому подписан.
 */
export const RunPlanCard: React.FC<{
  pending: PendingPlan;
  onWrite: (plan: string) => void;
  onRegenerate: (plan: string) => void;
  onStop: () => void;
}> = ({ pending, onWrite, onRegenerate, onStop }) => {
  const [draft, setDraft] = useState(pending.plan);
  useEffect(() => {
    setDraft(pending.plan);
  }, [pending.chapterNumber, pending.plan]);

  const changed = draft.trim() !== pending.plan.trim();

  return (
    <div className="space-y-2">
      <p className="text-2xs leading-snug text-muted-foreground">
        План можно поправить до текста: правка уйдёт в книгу, и проза напишется уже по
        ней.
        {pending.ideasCount > 0 && pending.ideasSourceChapter !== undefined && (
          <>
            {' '}
            Идеи в работу: {ideasLabel(pending.ideasCount)} · из главы{' '}
            {pending.ideasSourceChapter}.
          </>
        )}
      </p>
      <textarea
        data-testid="run-plan-editor"
        value={draft}
        onChange={event => setDraft(event.target.value)}
        aria-label={`План главы ${pending.chapterNumber}`}
        className="h-40 w-full resize-y rounded-xl border border-zinc-200 bg-white p-2.5 text-2xs leading-relaxed text-zinc-800 outline-none focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/20 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          className="h-8 gap-1.5 rounded-xl bg-primary px-3 text-2xs font-semibold text-primary-foreground hover:bg-primary/90"
          data-testid="run-plan-write"
          onClick={() => onWrite(draft)}
        >
          <Pencil className="h-3.5 w-3.5" />
          {changed ? 'Написать главу с правкой' : 'Написать главу'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 rounded-xl text-2xs"
          onClick={() => onRegenerate(draft)}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Пересобрать план
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto h-8 gap-1.5 rounded-xl text-2xs"
          onClick={onStop}
        >
          <Square className="h-3 w-3" />
          Остановить прогон
        </Button>
      </div>
      <p className="text-2xs leading-snug text-muted-foreground">
        «Пересобрать план» — повтор этапа плана: ещё один запрос к модели со своим расходом
        токенов.
      </p>
    </div>
  );
};
