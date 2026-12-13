import React from 'react';
import { AlertTriangle, Download, HardDrive } from 'lucide-react';
import { Button } from '../ui/button';
import type { StorageStatus } from '../../utils/storage';
import type { BackupReminderState } from '../../utils/backupReminder';
import { formatBytes } from '../../utils/bytes';

/**
 * Занято байт **данными приложения** — то же число, что в индикаторе.
 *
 * Почему не `usedBytes`: это оценка всего origin (чужие ключи, кэши), и в плашке
 * «почти заполнено» она пугала бы объёмом, который автор уменьшить не может.
 * Старые статусы (кэш сессии) несут только КБ — они остаются фолбэком.
 */
function usedLabel(status: StorageStatus): string {
  return formatBytes(status.appBytes ?? status.usedBytes ?? status.usedKb * 1024);
}

/**
 * Плашки здоровья хранилища на списке книг.
 *
 * Вынесено из `ProjectManager.tsx` по готовому шву: обе плашки — про хранилище, а
 * не про список, и вместе с ним файл перестаёт влезать в бюджет 400 строк.
 * Компоненты без состояния: всё приходит пропсами, решение «открыть экспорт»
 * остаётся за страницей.
 */

/** Квота, переполнение и любой сбой отложенной записи. */
export const StorageHealthBanner: React.FC<{
  storageStatus: StorageStatus;
  lastQuotaError: string | null;
  lastStorageError: string | null;
  onOpenExport?: () => void;
  onClearQuotaError: () => void;
  onClearStorageError: () => void;
}> = ({ storageStatus, lastQuotaError, lastStorageError, onOpenExport, onClearQuotaError, onClearStorageError }) => (
  <div className="p-4 rounded-2xl bg-warning/10 dark:bg-warning/15 border border-warning/25 dark:border-warning/30 flex items-start justify-between gap-3 text-warning dark:text-warning text-xs">
    <div className="flex items-start gap-2.5">
      <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" />
      <div>
        <p className="font-semibold mb-0.5">
          {lastStorageError
            ? 'Не удалось записать данные в хранилище браузера'
            : 'Внимание: хранилище браузера почти заполнено!'}
        </p>
        <p className="text-warning dark:text-warning">
          {lastStorageError ||
            lastQuotaError ||
            `Использовано ${usedLabel(storageStatus)}. Рекомендуется регулярно выгружать резервные копии книг в JSON.`}
        </p>
      </div>
    </div>
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => onOpenExport?.()}
        className="text-warning dark:text-warning hover:bg-warning/90 hover:text-warning-foreground dark:hover:text-warning-foreground"
      >
        Бэкап
      </Button>
      {(lastQuotaError || lastStorageError) && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (lastQuotaError) onClearQuotaError();
            if (lastStorageError) onClearStorageError();
          }}
          className="text-warning dark:text-warning hover:bg-warning/90 hover:text-warning-foreground dark:hover:text-warning-foreground"
        >
          Закрыть
        </Button>
      )}
    </div>
  </div>
);

/** Напоминание о резервной копии: только при превышении порога работы. */
export const BackupReminderBanner: React.FC<{
  reminder: BackupReminderState;
  onBackup?: () => void;
}> = ({ reminder, onBackup }) => (
  <div
    data-testid="backup-reminder"
    className="flex items-start justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-white p-4 text-xs dark:border-zinc-800 dark:bg-zinc-900"
  >
    <div className="flex items-start gap-2.5">
      <HardDrive className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
      <div>
        <p className="font-semibold text-zinc-800 dark:text-zinc-100">
          Пора сделать резервную копию
        </p>
        <p className="mt-0.5 leading-relaxed text-muted-foreground">
          {reminder.summary} Рукопись живёт только в этом браузере — выгрузите бэкап, чтобы её не
          потерять.
        </p>
      </div>
    </div>
    <Button
      variant="outline"
      size="sm"
      onClick={() => onBackup?.()}
      disabled={!onBackup}
      className="shrink-0 gap-1.5"
    >
      <Download className="h-3.5 w-3.5 text-primary" />
      Выгрузить
    </Button>
  </div>
);
