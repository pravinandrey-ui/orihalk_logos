import React, { useState } from 'react';
import { BookOpen } from 'lucide-react';
import { Button } from '../ui/button';
import { EntityChangesDialog } from './EntityChangesDialog';
import { describeRunBible, summarizeRunEntities } from '../../utils/runBibleSummary';
import { chaptersLabel } from '../../utils/pluralize';
import type { RunEntities } from '../../stores/useRunStore';

/**
 * Строка «что прогон сделал с Библией»: «+3 персонажа · 5 обновлений · 1 линия
 * закрыта» и кнопка «Что изменилось».
 *
 * Диалог не новый: открывается существующий `EntityChangesDialog` на склейке
 * диффов за прогон и в режиме просмотра — записи уже применены по главам, второй
 * путь записи Библии не появляется.
 */
export const RunBibleStrip: React.FC<{ runEntities: RunEntities | null }> = ({ runEntities }) => {
  const [open, setOpen] = useState(false);
  const summary = summarizeRunEntities(runEntities);
  if (!summary || !runEntities) return null;

  return (
    <div
      data-testid="run-bible-strip"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-primary/20 bg-primary/5 px-2.5 py-1.5 text-2xs text-zinc-700 dark:border-primary/25 dark:bg-primary/10 dark:text-zinc-200"
    >
      <BookOpen className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
      <span className="min-w-0 flex-1 font-medium">Библия: {describeRunBible(summary)}</span>
      <Button
        size="sm"
        variant="ghost"
        className="h-7 rounded-lg px-2 text-2xs underline decoration-dotted underline-offset-2"
        onClick={() => setOpen(true)}
      >
        Что изменилось
      </Button>
      <EntityChangesDialog
        open={open}
        onOpenChange={setOpen}
        diff={runEntities.diff}
        chapterTitle={`прогон · ${chaptersLabel(summary.chapters)}`}
        readOnly
      />
    </div>
  );
};
