import React from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { countLabel } from '../../utils/pluralize';
import { AlertTriangle, Play } from 'lucide-react';

interface ChapterOverrunDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Остаток до финала на момент запуска. */
  remaining: number;
  /** Сколько глав запрошено сгенерировать. */
  requested: number;
  /** Целевое число глав книги до расширения. */
  target: number;
  /** Новая цель книги после расширения. */
  extendTargetTo: number;
  /** Сколько глав с текстом получат новый план (0 — ни одной). */
  replanned: number;
  /** Подтверждение: цель обновляется, прогон стартует. */
  onConfirm: () => void;
}

const CHAPTER_FORMS: [string, string, string] = ['глава', 'главы', 'глав'];

/**
 * Подтверждение расширения книги. Размер прогона — не целевое число глав:
 * запрос больше остатка до финала сдвигает финал, и без обновления
 * `targetChapterCount` финализация прошла бы через одну главу от старой цели.
 *
 * Обещание про написанные главы честное: «останутся как есть» верно только при
 * старте не ниже фронтира. Если диапазон захватывает главы с текстом, здесь
 * сказано прямо, что у них пересоберётся план (текст при этом остаётся), а
 * подтверждение будет следующим шагом (`ChapterReplanDialog`).
 */
export const ChapterOverrunDialog: React.FC<ChapterOverrunDialogProps> = ({
  open,
  onOpenChange,
  remaining,
  requested,
  target,
  extendTargetTo,
  replanned,
  onConfirm,
}) => (
  <ModalShell
    open={open}
    onOpenChange={onOpenChange}
    size="sm"
    icon={<AlertTriangle className="h-5 w-5" />}
    iconTone="warning"
    title={`Расширить книгу до ${countLabel(extendTargetTo, CHAPTER_FORMS)}?`}
    description="Финал сместится — финализация пройдёт по новой цели"
    footer={
      <>
        <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-xl text-xs">
          Отмена
        </Button>
        <Button
          onClick={onConfirm}
          className="gap-1.5 rounded-xl bg-primary text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
        >
          <Play className="h-3.5 w-3.5" />
          Расширить и запустить
        </Button>
      </>
    }
  >
    <div className="space-y-3 text-xs leading-relaxed text-zinc-600 dark:text-muted-foreground">
      <p>
        До финала оставалось {countLabel(remaining, CHAPTER_FORMS)}, запрошено{' '}
        {countLabel(requested, CHAPTER_FORMS)}. Целевое число глав книги станет{' '}
        <strong className="font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">
          {countLabel(extendTargetTo, CHAPTER_FORMS)}
        </strong>{' '}
        вместо {countLabel(target, CHAPTER_FORMS)}, финал сместится — финализация пройдёт уже по
        новой цели.
      </p>
      <p
        data-testid="chapter-overrun-rewrite-note"
        className="rounded-xl border border-warning/25 bg-warning/10 p-2.5 text-2xs leading-snug text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning"
      >
        {replanned > 0
          ? `У ${countLabel(replanned, CHAPTER_FORMS)} с текстом план пересоберётся — подтверждение будет следующим шагом.`
          : 'Уже написанные главы останутся как есть: прогон допишет новые, а не перепишет готовые.'}
      </p>
    </div>
  </ModalShell>
);
