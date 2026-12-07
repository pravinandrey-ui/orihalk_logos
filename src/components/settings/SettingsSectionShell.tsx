import React from 'react';
import { cn } from '@/lib/utils';

interface SettingsSectionShellProps {
  /** Якорь карточки: `data-testid` и `id` — один и тот же адрес. */
  anchor: string;
  /** Короткая подсветка после перехода из поиска (1.2s, дальше тишина). */
  highlighted?: boolean;
  className?: string;
  children: React.ReactNode;
}

/**
 * Обёртка карточки настройки: адрес для поиска и палитры команд.
 *
 * Якорь и `data-testid` совпадают намеренно — по ним ходят и deep-link, и e2e,
 * и поиск. Кольцо подсветки живёт ровно одну анимацию: после перехода автору
 * нужно увидеть, куда он попал, а не мигать всю сессию.
 */
export const SettingsSectionShell: React.FC<SettingsSectionShellProps> = ({
  anchor,
  highlighted = false,
  className,
  children,
}) => (
  <div
    id={anchor}
    data-testid={anchor}
    className={cn(
      'scroll-mt-24 rounded-2xl transition-shadow duration-300',
      highlighted && 'ring-2 ring-primary/40 ring-offset-2 ring-offset-background',
      className
    )}
  >
    {children}
  </div>
);
