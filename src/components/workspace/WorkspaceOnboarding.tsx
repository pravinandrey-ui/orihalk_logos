import { KeyRound, Sparkles, X } from 'lucide-react';

/**
 * Подсказка онбординга. Живёт ПОД верхней строкой рабочей зоны (48px), чтобы не
 * сдвигать линию правой панели ни при первом запуске, ни при сбое.
 *
 * Показывается и без ключа API: бесплатный внешний чат — законный первый путь,
 * и молчать о нём значит оставить нового автора с одним тостом.
 */
export function WorkspaceOnboarding({
  onDismiss,
  hasKey,
  onOpenApiSettings,
}: {
  onDismiss: () => void;
  hasKey: boolean;
  onOpenApiSettings: () => void;
}) {
  return (
    <div
      data-testid="workspace-onboarding"
      className="flex shrink-0 items-start justify-between gap-3 border-b border-zinc-200/80 bg-zinc-50/80 px-4 py-2.5 text-xs text-muted-foreground dark:border-zinc-800/80 dark:bg-zinc-900/40"
    >
      <span className="flex items-start gap-2 leading-relaxed">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>
          <strong className="font-semibold text-zinc-700 dark:text-zinc-200">
            Первый шаг — глава 1:
          </strong>{' '}
          напишите текст сами или запустите чип «План» / «Текст». Дальше — обновление Библии,
          критика и ревизия; шаги видны в шапке главы.
          {hasKey ? (
            <span className="block text-2xs opacity-80">
              Ключ API готов: чипы этапов запускаются сразу.
            </span>
          ) : (
            <span className="mt-1 flex flex-wrap items-center gap-2" data-testid="onboarding-no-key">
              <span className="text-2xs opacity-80">
                Без ключа тоже можно: выберите «Чат» в чипе этапа — промпт скопируется в бесплатный
                внешний чат.
              </span>
              <button
                type="button"
                onClick={onOpenApiSettings}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-primary/30 px-2 py-0.5 text-2xs font-semibold text-primary hover:bg-primary/10"
              >
                <KeyRound className="h-3 w-3" />
                Ввести ключ
              </button>
            </span>
          )}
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
