import React from 'react';
import { Badge } from '../ui/badge';

/** Заголовок шага воронки с номером и иконкой. */
export const StepHeader: React.FC<{
  step: number;
  icon: React.ReactNode;
  title: string;
  extra?: React.ReactNode;
}> = ({ step, icon, title, extra }) => (
  <div className="flex items-center justify-between gap-2">
    <span className="flex items-center gap-2 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 text-2xs font-bold text-primary dark:bg-primary/15 dark:text-primary">
        {step}
      </span>
      <span className="flex items-center gap-1.5">
        {icon}
        {title}
      </span>
    </span>
    {extra}
  </div>
);

/**
 * «Паспорт правок» в шапке внешнего этапа: видно, что именно уйдёт ревизору.
 * Нет замечаний — честная нейтральная строка вместо пустого места.
 */
export function ExternalCritiqueNotes({
  count,
  sources,
}: {
  count?: number;
  sources?: string[];
}) {
  const hasNotes = (count || 0) > 0;

  return (
    <div
      data-testid="external-critique-notes"
      className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-zinc-100/80 px-2.5 py-1.5 text-2xs leading-snug text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300"
    >
      {hasNotes ? (
        <>
          <span className="font-semibold">Замечания для ревизии: {count}</span>
          {(sources || []).map(source => (
            <Badge key={source} variant="secondary" className="rounded-lg text-2xs">
              {source}
            </Badge>
          ))}
        </>
      ) : (
        <span>
          Замечаний нет: ревизия вернёт текст с точечными правками канона, если увидит противоречия
        </span>
      )}
    </div>
  );
}
