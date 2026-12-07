import { AlertCircle } from 'lucide-react';
import { Button } from '../ui/button';

/**
 * Инлайн-баннер ошибки агента. Стоит под верхней строкой рабочей зоны, поэтому
 * сбой не сдвигает линию правой панели.
 */
export function WorkspaceErrorBanner({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  return (
    <div
      data-testid="workspace-error-banner"
      className="flex shrink-0 items-center justify-between gap-3 border-b border-danger/25 bg-danger/10 px-4 py-2 text-xs text-danger dark:border-danger/30 dark:bg-danger/15 dark:text-danger"
    >
      <span className="flex items-center gap-2">
        <AlertCircle className="h-4 w-4 shrink-0 text-danger" />
        <span>{message}</span>
      </span>
      <Button
        variant="ghost"
        size="sm"
        onClick={onDismiss}
        className="h-6 text-xs text-danger hover:bg-danger/90 hover:text-danger-foreground dark:hover:text-danger-foreground dark:text-danger dark:hover:bg-danger/90 dark:hover:text-danger-foreground"
      >
        Скрыть
      </Button>
    </div>
  );
}
