import React, { useDeferredValue, useMemo } from 'react';
import { diffWords, type DiffToken } from '../../utils/textDiff';

function DiffColumn({
  tokens,
  side,
}: {
  tokens: DiffToken[];
  side: 'before' | 'after';
}) {
  return (
    <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-zinc-200/80 bg-background p-2.5 font-serif text-2xs leading-relaxed text-foreground scrollbar-soft dark:border-zinc-800">
      {tokens.map((token, index) => {
        if (side === 'before' && token.type === 'add') return null;
        if (side === 'after' && token.type === 'del') return null;
        const changed =
          (side === 'before' && token.type === 'del') ||
          (side === 'after' && token.type === 'add');
        return (
          <span
            key={index}
            className={
              changed
                ? side === 'before'
                  ? 'rounded bg-danger/15 px-0.5 text-danger'
                  : 'rounded bg-success/15 px-0.5 text-success'
                : undefined
            }
          >
            {token.text}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Подсветка различий двух открытых глав. Текст редакторов не меняем: сравнение
 * идёт отдельной полосой по пословному diff и обновляется отложенно, чтобы
 * набор в длинной главе не тормозил.
 */
export const ChapterDiffStrip: React.FC<{
  leftTitle: string;
  rightTitle: string;
  leftText: string;
  rightText: string;
}> = ({ leftTitle, rightTitle, leftText, rightText }) => {
  const deferredLeft = useDeferredValue(leftText);
  const deferredRight = useDeferredValue(rightText);
  const tokens = useMemo(
    () => diffWords(deferredLeft, deferredRight),
    [deferredLeft, deferredRight]
  );
  const changed = tokens.filter(token => token.type !== 'equal').length;
  const stale = deferredLeft !== leftText || deferredRight !== rightText;

  return (
    <section
      data-testid="two-chapters-diff"
      className="shrink-0 space-y-1.5 border-b border-zinc-200/80 bg-zinc-50/50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/30"
    >
      <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
        <span className="font-semibold uppercase tracking-wider">Различия глав</span>
        <span className="tabular-nums">
          {stale ? 'обновляю…' : changed === 0 ? 'тексты совпадают' : `изменённых фрагментов: ${changed}`}
        </span>
      </div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        <div className="min-w-0 space-y-1">
          <div className="truncate text-2xs font-semibold text-foreground">{leftTitle}</div>
          <DiffColumn tokens={tokens} side="before" />
        </div>
        <div className="min-w-0 space-y-1">
          <div className="truncate text-2xs font-semibold text-foreground">{rightTitle}</div>
          <DiffColumn tokens={tokens} side="after" />
        </div>
      </div>
    </section>
  );
};
