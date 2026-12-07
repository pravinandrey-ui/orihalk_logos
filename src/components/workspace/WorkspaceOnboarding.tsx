import { Sparkles, X } from 'lucide-react';

/**
 * Подсказка онбординга. Живёт ПОД верхней строкой рабочей зоны (48px), чтобы не
 * сдвигать линию правой панели ни при первом запуске, ни при сбое.
 */
export function WorkspaceOnboarding({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div
      data-testid="workspace-onboarding"
      className="flex shrink-0 items-start justify-between gap-3 border-b border-zinc-200/80 bg-zinc-50/80 px-4 py-2.5 text-xs text-muted-foreground dark:border-zinc-800/80 dark:bg-zinc-900/40"
    >
      <span className="flex items-start gap-2 leading-relaxed">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>
          <strong className="font-semibold text-zinc-700 dark:text-zinc-200">
            Как это работает:
          </strong>{' '}
          план → текст → обновление Библии → критика → ревизия. Шаги пайплайна в шапке главы и
          задачи в правой панели подскажут, что делать дальше.
        </span>
      </span>
      <button
        onClick={onDismiss}
        className="shrink-0 text-muted-foreground transition-colors hover:text-zinc-700 dark:hover:text-zinc-200"
        aria-label="Скрыть подсказку"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
