import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { ModalShell } from './modal-shell';
import { resolveConfirm, subscribeConfirm, type ConfirmRequest } from '../../utils/confirmAction';

/**
 * Единственное место, где рисуются подтверждения разрушающих действий.
 *
 * Монтируется один раз (`pages/Index.tsx`) и слушает `utils/confirmAction.ts`:
 * места вызова не тащат состояние и пропсы, а каркас всегда один — иконка в
 * плашке `bg-danger/10`, заголовок-вопрос, пояснение и пара кнопок
 * «Отмена» / разрушающее действие. Нативных `confirm()` в приложении нет —
 * это ловит страж `utils/__tests__/noNativeConfirm.test.ts`.
 */
export const ConfirmDialogHost: React.FC = () => {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);

  useEffect(() => subscribeConfirm(setRequest), []);

  if (!request) return null;

  const answer = (value: boolean) => {
    setRequest(null);
    resolveConfirm(value);
  };

  return (
    <ModalShell
      open
      onOpenChange={next => {
        if (!next) answer(false);
      }}
      size="md"
      testId="confirm-dialog"
      icon={<AlertTriangle className="h-5 w-5" />}
      iconTone="danger"
      title={request.title}
      description={request.description}
      footer={
        <>
          <Button
            variant="outline"
            onClick={() => answer(false)}
            data-testid="confirm-dialog-cancel"
            className="rounded-xl text-xs"
          >
            {request.cancelLabel ?? 'Отмена'}
          </Button>
          <Button
            onClick={() => answer(true)}
            data-testid="confirm-dialog-accept"
            className={cn(
              'rounded-xl text-xs',
              // design-allow: подтверждение — действие, не состояние выбора
              request.danger
                ? 'bg-danger text-danger-foreground hover:bg-danger/90'
                : 'bg-primary text-primary-foreground hover:bg-primary/90'
            )}
          >
            {request.confirmLabel ?? 'Удалить'}
          </Button>
        </>
      }
      padded={false}
    />
  );
};
