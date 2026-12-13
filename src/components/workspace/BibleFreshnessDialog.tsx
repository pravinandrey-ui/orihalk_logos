import React from 'react';
import { Chapter } from '../../types/book';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { BookMarked, ExternalLink, Loader2, RefreshCw, AlertTriangle } from 'lucide-react';

interface BibleFreshnessDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  staleChapters: Chapter[];
  /**
   * Канал этапа «Мир». `external` — Библию обновляет ручной этап в бесплатном
   * чате, поэтому кнопки «Обновить через API» здесь нет.
   */
  worldChannel?: 'api' | 'external';
  /** Открыть этап «Мир» в диалоге внешнего чата (для `worldChannel === 'external'`). */
  onOpenWorldStage?: () => void;
  /** Показывается, пока идёт обновление Библии. */
  isUpdating?: boolean;
  onUpdateAndContinue: () => void;
  onContinueAnyway: () => void;
  onCancel: () => void;
}

/**
 * Мягкое предупреждение о том, что Библия может быть неактуальна: после её
 * последнего обновления в главах появился новый текст. Не блокирует работу —
 * предлагает сначала обновить Библию либо продолжить как есть.
 */
export const BibleFreshnessDialog: React.FC<BibleFreshnessDialogProps> = ({
  open,
  onOpenChange,
  staleChapters,
  worldChannel = 'api',
  onOpenWorldStage,
  isUpdating,
  onUpdateAndContinue,
  onContinueAnyway,
  onCancel,
}) => {
  const numbers = staleChapters.map(c => c.number).sort((a, b) => a - b);
  const preview = numbers.slice(0, 8).join(', ');
  const more = numbers.length > 8 ? ` и ещё ${numbers.length - 8}` : '';
  const external = worldChannel === 'external';

  return (
    <ModalShell
      open={open}
      onOpenChange={next => {
        if (!next && !isUpdating) onCancel();
        onOpenChange(next);
      }}
      size="lg"
      icon={<BookMarked className="h-5 w-5" />}
      iconTone="warning"
      title="Библия может быть неактуальна"
      description="После последнего обновления Библии в главах появился новый текст"
      footer={
        <>
          <Button
            variant="ghost"
            onClick={onCancel}
            disabled={isUpdating}
            className="rounded-xl text-xs text-muted-foreground"
          >
            Отмена
          </Button>
          <Button
            variant="outline"
            onClick={onContinueAnyway}
            disabled={isUpdating}
            className="rounded-xl text-xs"
          >
            Продолжить как есть
          </Button>
          {external ? (
            <Button
              onClick={onOpenWorldStage}
              disabled={!onOpenWorldStage}
              data-testid="bible-freshness-open-world"
              className="rounded-xl text-xs gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Открыть «Мир» в чате
            </Button>
          ) : (
            <Button
              onClick={onUpdateAndContinue}
              disabled={isUpdating}
              className="rounded-xl text-xs gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {isUpdating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Обновляем Библию…
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  Обновить Библию и продолжить
                </>
              )}
            </Button>
          )}
        </>
      }
    >

        <div className="my-3 space-y-3">
          <div className="flex items-start gap-2 rounded-2xl border border-warning/25 bg-warning/10 p-3 text-xs leading-relaxed text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              В главах {preview}
              {more} появились изменения после того, как Библия обновлялась в последний раз.
              Агенты могут опереться на устаревшие данные.
            </span>
          </div>

          <p className="text-2xs leading-relaxed text-muted-foreground">
            {external
              ? 'Этап «Мир» работает в бесплатном чате: Библия обновится, когда вы выполните его вручную и примените ответ. Ключ API для этого не нужен.'
              : '«Обновить Библию и продолжить» прогонит Хранителя мира по новым главам и актуализирует персонажей, локации, предметы и линии перед тем, как продолжить.'}
          </p>
        </div>

    </ModalShell>
  );
};
