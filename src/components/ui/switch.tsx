import * as React from 'react';
import { cn } from '@/lib/utils';

export interface SwitchProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'children'> {
  /** Состояние тумблера. */
  checked?: boolean;
  /** Переключение состояния (получает новое значение). */
  onCheckedChange?: (checked: boolean) => void;
}

/**
 * Переиспользуемый тумблер.
 *
 * Ползунок позиционируется **явно** (`left` + `translate-x-*`), а не от статической
 * позиции: у `<button>` по умолчанию `text-align: center`, из-за чего `absolute`
 * без `left` отсчитывался от центра и крайнее положение уезжало за границу трека.
 */
export const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(
  ({ checked = false, onCheckedChange, className, disabled, onClick, ...props }, ref) => (
    <button
      {...props}
      ref={ref}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={event => {
        onClick?.(event);
        if (event.defaultPrevented || disabled) return;
        onCheckedChange?.(!checked);
      }}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        'disabled:cursor-not-allowed disabled:opacity-50',
        // Выключенный трек: `zinc-700` на карточке давал 1,6:1 — дорожку просто не
        // видно. `zinc-600` + видимая рамка держат ≥3:1, как требует WCAG для
        // границ UI-компонентов. Включённый остаётся `primary` (белый ползунок
        // читается), рамка у него прозрачная — лишний контур не нужен.
        checked
          ? 'border-transparent bg-primary'
          : 'border-zinc-400 bg-zinc-300 dark:border-zinc-500/60 dark:bg-zinc-600',
        className
      )}
    >
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute left-0.5 top-1/2 block h-4 w-4 -translate-y-1/2 rounded-full bg-white shadow-sm transition-transform duration-200',
          checked ? 'translate-x-4' : 'translate-x-0'
        )}
      />
    </button>
  )
);

Switch.displayName = 'Switch';
