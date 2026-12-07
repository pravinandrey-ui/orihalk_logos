import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Loader2, RotateCcw } from 'lucide-react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { cn } from '@/lib/utils';
import { formatBytes } from '../../utils/bytes';
import { formatIsoDate } from '../../utils/time';
import { askConfirm } from '../../utils/confirmAction';
import { showSuccess } from '../../utils/toast';
import { getErrorMessage } from '../../utils/errors';
import { countLabel } from '../../utils/pluralize';
import { dayStamp, workspaceCopyName, type WorkspaceCopyInfo } from '../../utils/workspaceCopies';
import type { TransferResult } from '../../utils/workspaceTransfer';

export interface RestoreFromFolderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Суточные копии, свежие сверху (их читает `hooks/useWorkspaceCopies`). */
  copies: WorkspaceCopyInfo[];
  /** Сколько копий держим — для строки «3 из 7». */
  keep: number;
  onRestore: (name: string) => Promise<TransferResult>;
}

/** Подпись дня копии: «сегодня» читается быстрее даты, остальные — датой. */
function copyDayLabel(copy: WorkspaceCopyInfo): string {
  return copy.name === workspaceCopyName(Date.now())
    ? 'сегодня'
    : formatIsoDate(dayStamp(copy.at));
}

/**
 * Восстановление пространства из суточной копии в папке.
 *
 * Это не «загрузить файл»: папка уже выбрана автором, копии лежат в ней, и
 * вопрос только в том, какую взять. Поэтому список, а не выбор файла — и один
 * честный текст о том, что произойдёт: книги добавляются копиями, настройки и
 * Библиотека заменяются.
 */
export const RestoreFromFolderDialog: React.FC<RestoreFromFolderDialogProps> = ({
  open,
  onOpenChange,
  copies,
  keep,
  onRestore,
}) => {
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setSelected(null);
      setError(null);
      setBusy(false);
      return;
    }
    // Свежая копия — самый вероятный выбор, её и подсвечиваем.
    setSelected(copies[0]?.name ?? null);
    setError(null);
  }, [open, copies]);

  const handleRestore = async () => {
    const copy = copies.find(item => item.name === selected);
    if (!copy) return;
    const confirmed = await askConfirm({
      title: `Восстановить копию за ${copyDayLabel(copy)}?`,
      description:
        'Книги из копии добавятся отдельными записями — открытые сейчас не затрутся. Промпты агентов, пайплайны, Библиотека, статистика и настройки заменятся данными копии.',
      confirmLabel: 'Восстановить',
    });
    if (!confirmed) return;

    setBusy(true);
    setError(null);
    try {
      const result = await onRestore(copy.name);
      if (!result.success) {
        setError(result.error || 'Не удалось восстановить копию');
        return;
      }
      showSuccess(`Восстановлено: ${result.summary ?? 'данные из копии'}`);
      onOpenChange(false);
    } catch (err) {
      setError(getErrorMessage(err) || 'Ошибка восстановления');
    } finally {
      setBusy(false);
    }
  };

  const footer = (
    <div className="flex w-full flex-wrap items-center justify-end gap-2 [&>button]:shrink-0">
      <Button variant="ghost" onClick={() => onOpenChange(false)} className="rounded-xl text-xs">
        Отмена
      </Button>
      <Button
        onClick={() => void handleRestore()}
        disabled={!selected || busy}
        data-testid="restore-from-folder-apply"
        className="gap-1.5 rounded-xl bg-primary text-xs text-primary-foreground hover:bg-primary/90"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
        Восстановить
      </Button>
    </div>
  );

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      testId="restore-from-folder"
      icon={<RotateCcw className="h-5 w-5" />}
      title="Восстановить из папки"
      description={`Суточные копии всего пространства. В папке ${countLabel(copies.length, ['копия', 'копии', 'копий'])} из ${keep}.`}
      footer={footer}
    >
      <div className="space-y-3">
        {copies.length === 0 ? (
          <p className="rounded-2xl bg-muted/60 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
            Копий в папке нет. Снимите первую кнопкой «Сохранить сейчас» — дальше копия будет
            появляться сама, один файл в сутки.
          </p>
        ) : (
          <div className="space-y-1.5" role="radiogroup" aria-label="Какую копию восстановить">
            {copies.map(copy => {
              const active = copy.name === selected;
              return (
                <button
                  key={copy.name}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid="restore-copy-row"
                  onClick={() => {
                    setSelected(copy.name);
                    setError(null);
                  }}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors',
                    // Выбранное — нейтральная поверхность и акцентная полоса,
                    // а не фон действия (`docs/DESIGN_SYSTEM.md` §4).
                    active
                      ? 'border-primary/40 bg-muted/60 dark:border-primary/40 dark:bg-zinc-700/60'
                      : 'border-border hover:bg-muted/40'
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'h-8 w-1 shrink-0 rounded-full',
                      active ? 'bg-primary' : 'bg-transparent'
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold text-foreground">
                      {copyDayLabel(copy)}
                      {copy.name === workspaceCopyName(Date.now()) && (
                        <span className="ml-1.5 rounded-full border border-primary/25 bg-primary/10 px-1.5 align-middle text-2xs font-semibold text-primary">
                          свежая
                        </span>
                      )}
                    </span>
                    <span className="block text-2xs text-muted-foreground">
                      {copy.name}
                      {copy.bytes !== null && ` · ${formatBytes(copy.bytes)}`}
                    </span>
                  </span>
                  {active && <Check className="h-4 w-4 shrink-0 text-primary" />}
                </button>
              );
            })}
          </div>
        )}

        <p className="text-2xs leading-relaxed text-muted-foreground">
          Книги из копии добавятся отдельными записями: то, что открыто сейчас, не исчезнет.
          Промпты агентов, пайплайны, Библиотека и настройки станут такими, какими были в день
          копии.
        </p>

        {error && (
          <div className="flex items-start gap-2 rounded-2xl border border-danger/25 bg-danger/10 p-3 text-xs text-danger dark:border-danger/30 dark:bg-danger/15">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="leading-snug">{error}</span>
          </div>
        )}
      </div>
    </ModalShell>
  );
};
