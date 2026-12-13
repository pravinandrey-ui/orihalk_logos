import React from 'react';
import { Activity } from 'lucide-react';
import { DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';

/**
 * Шапка окна прогона — по образцу шапки мастера (`WizardHeader`).
 *
 * Здесь два факта и ни одного повтора: что за прогон и что закрытие окна ничего
 * не останавливает. Подпись паузы остаётся в полосе и в карточке паузы — в
 * заголовке она была бы третьим входом к тому же решению.
 *
 * **Одна кнопка закрытия.** Раньше «Свернуть» и встроенный крестик `DialogContent`
 * (`right-4 top-4`) вызывали одно и то же `onOpenChange(false)` — два входа к
 * одному действию в одной шапке. Крестик выключен (`ModalShell hideClose`),
 * поэтому правый отступ больше не резервирует под него место.
 */
export const RunMonitorHeader: React.FC<{
  title: string;
  onCollapse: () => void;
}> = ({ title, onCollapse }) => (
  <div className="min-w-0 border-b border-zinc-200/80 bg-zinc-50/70 pb-4 pl-4 pr-4 pt-5 dark:border-zinc-800 dark:bg-zinc-900/40 sm:pl-6 sm:pr-6">
    <DialogHeader className="space-y-0">
      <div className="flex items-start gap-3">
        <div className="shrink-0 rounded-2xl bg-primary p-2.5 text-primary-foreground">
          <Activity className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <DialogTitle className="truncate text-base font-bold leading-tight text-zinc-900 dark:text-zinc-100 sm:text-lg">
            {title}
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-2xs leading-snug text-muted-foreground dark:text-muted-foreground sm:text-xs">
            Закрытие окна не останавливает прогон: он продолжит идти в полосе снизу
          </DialogDescription>
        </div>
        <Button
          variant="outline"
          size="xs"
          onClick={onCollapse}
          aria-label="Свернуть монитор в полосу"
          data-testid="run-monitor-collapse"
          className="shrink-0 gap-1.5 rounded-lg text-2xs"
        >
          Свернуть
        </Button>
      </div>
    </DialogHeader>
  </div>
);
