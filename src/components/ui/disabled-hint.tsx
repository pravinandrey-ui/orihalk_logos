import * as React from 'react';
import { cn } from '@/lib/utils';
import { focusRingClass } from './selection';

/**
 * Фокусируемая обёртка недоступного действия.
 *
 * У `disabled`-кнопки нет ни pointer-, ни клавиатурных событий: Tooltip на ней
 * не открывается, а причина отказа остаётся невидимой и неозвученной.
 * Обёртка принимает фокус, носит причину доступным именем и держит тултип на
 * себе, пока сама кнопка остаётся честно выключенной.
 */
type DisabledHintProps = React.HTMLAttributes<HTMLSpanElement> & {
  reason: string;
  children: React.ReactNode;
  className?: string;
  testId?: string;
};

export const DisabledHint = React.forwardRef<HTMLSpanElement, DisabledHintProps>(
  ({ reason, children, className, testId, ...rest }, ref) => (
    <span
      {...rest}
      ref={ref}
      tabIndex={0}
      role="group"
      aria-label={reason}
      data-testid={testId}
      className={cn('inline-flex shrink-0 rounded-lg', focusRingClass, className)}
    >
      {children}
    </span>
  )
);
DisabledHint.displayName = 'DisabledHint';
