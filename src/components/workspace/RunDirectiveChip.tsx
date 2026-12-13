import React from 'react';
import { Megaphone, X } from 'lucide-react';
import { useRunStore } from '../../stores/useRunStore';

/**
 * Чип «указание на прогон» в мониторе: виден на всех вкладках.
 *
 * Указание — сессионное влияние, в книгу не пишется, поэтому единственная
 * опасность — про него забыть. Чип напоминает, о чём именно прогон просили, и
 * даёт снять указание на ходу: следующий этап соберётся уже без него.
 */
export const RunDirectiveChip: React.FC = () => {
  const directive = useRunStore(state => state.runDirective);
  const setRunDirective = useRunStore(state => state.setRunDirective);
  if (!directive) return null;

  return (
    <div
      data-testid="run-directive-chip"
      className="flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 py-0.5 pl-2 pr-1 text-2xs text-primary dark:border-primary/30"
    >
      <Megaphone className="h-3 w-3 shrink-0" aria-hidden />
      <span className="max-w-[16rem] truncate" title={directive}>
        указание: {directive}
      </span>
      <button
        type="button"
        onClick={() => setRunDirective(null)}
        aria-label="Снять указание на прогон"
        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-primary/15"
      >
        <X className="h-2.5 w-2.5" aria-hidden />
      </button>
    </div>
  );
};
