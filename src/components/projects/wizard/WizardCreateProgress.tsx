import type { FC } from 'react';
import { Loader2, X } from 'lucide-react';
import { Button } from '../../ui/button';
import { Note } from '../../ui/note';

interface WizardCreateProgressProps {
  /** Идёт создание произведения — показываем прогресс-панель. */
  isCreating: boolean;
  /** Текущий подшаг создания (для прогресс-панели). */
  creatingSubstep: string | null;
  /** Инлайн-подсказка создания: сколько названий глав дала модель. */
  creatingNote: string | null;
  /** Мягкая отмена: прерывание между подшагами. */
  onCancelCreate: () => void;
  /** Создание остановлено автором: пометка вместо ошибки. */
  createCancelled: boolean;
}

/**
 * Верхняя полоса шага запуска: прогресс создания произведения и пометка об
 * отмене. Живёт отдельно, потому что это единственное место шага, которое
 * меняется во время запроса: остальные плитки в это время только читаются.
 */
export const WizardCreateProgress: FC<WizardCreateProgressProps> = ({
  isCreating,
  creatingSubstep,
  creatingNote,
  onCancelCreate,
  createCancelled,
}) => (
  <>
    {isCreating && (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 border-l-4 border-l-primary bg-zinc-50 p-3 dark:border-zinc-800 dark:border-l-primary dark:bg-zinc-800/40">
        <div className="flex min-w-0 items-center gap-2.5">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary dark:text-primary" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-primary dark:text-primary">
              Создаём произведение…
            </div>
            <div className="truncate text-2xs text-primary/80 dark:text-primary/80">
              {creatingSubstep || 'Подготовка'}
            </div>
            {/* Подсказка мастера, а не ошибка: модель дала меньше названий, чем
                плановых глав, остальные пронумерованы. */}
            {creatingNote && (
              <div
                data-testid="wizard-structure-note"
                className="mt-0.5 text-2xs leading-snug text-primary/80 dark:text-primary/80"
              >
                {creatingNote}
              </div>
            )}
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={onCancelCreate}
          className="h-7 shrink-0 gap-1.5 rounded-lg border-primary/20 bg-white text-2xs text-primary hover:bg-primary/15 hover:text-primary dark:border-primary/30 dark:bg-zinc-900 dark:text-primary"
        >
          <X className="h-3.5 w-3.5" /> Отменить
        </Button>
      </div>
    )}

    {/* Отмена создания — не ошибка: шаг остаётся открытым, книга не создана. */}
    {createCancelled && !isCreating && (
      <Note tone="note" testId="wizard-create-cancelled">
        Создание остановлено автором — книга не создана. Можно поправить настройки и запустить снова.
      </Note>
    )}
  </>
);
