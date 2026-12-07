import React, { useState } from 'react';
import { ShieldQuestion } from 'lucide-react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';

interface QualityGateDialogProps {
  open: boolean;
  chapterNumber: number;
  /** Сколько вызовов Критика потребует оценка «до/после». */
  calls: number;
  onOpenChange: (open: boolean) => void;
  onDecide: (assess: boolean, remember: boolean) => void;
}

/**
 * Компактный вопрос гейта качества: «Оценка ревизии: N вызовов Критика».
 *
 * Оценка «до/после» — не часть текста, а расход ключа, поэтому она спрашивается,
 * а не делается молча. «Без оценки» не отменяет ревизию: сравнение текста
 * показывается и без дельты. Галочка действует только на эту сессию.
 */
export const QualityGateDialog: React.FC<QualityGateDialogProps> = ({
  open,
  chapterNumber,
  calls,
  onOpenChange,
  onDecide,
}) => {
  const [remember, setRemember] = useState(false);

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      testId="quality-gate-dialog"
      icon={<ShieldQuestion className="h-5 w-5" />}
      iconTone="warning"
      title="Оценка ревизии"
      description={`Глава ${chapterNumber}: проверить, стало ли лучше?`}
      footer={
        <>
          <Button
            variant="outline"
            className="rounded-xl"
            onClick={() => onDecide(false, remember)}
          >
            Без оценки
          </Button>
          <Button
            className="rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => onDecide(true, remember)}
          >
            Оценить
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-xs leading-relaxed text-muted-foreground">
          Для дельты «до/после» нужен{' '}
          {calls === 1 ? 'один вызов Критика' : `${calls} вызова Критика`}. Ревизия
          применится в любом случае — оценка только покажет, стало ли лучше.
        </p>
        <label className="flex items-start gap-2.5 rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
          <Checkbox
            checked={remember}
            onCheckedChange={value => setRemember(value === true)}
            className="mt-0.5"
          />
          <span className="text-xs text-zinc-700 dark:text-zinc-300">
            Больше не спрашивать в этой сессии
          </span>
        </label>
      </div>
    </ModalShell>
  );
};
