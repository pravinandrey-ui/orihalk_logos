import React from 'react';
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSubTrigger,
} from '../ui/dropdown-menu';

/**
 * Мелкие части меню «…» строки действий: заголовок группы, строка действия и
 * триггер подменю. Живут отдельно, чтобы меню и подменю «Стиль и объём» не
 * импортировали друг друга (иначе — циклическая зависимость модулей).
 */

/** Заголовок группы внутри меню. */
export const MenuHeading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <DropdownMenuLabel className="px-2.5 py-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
    {children}
  </DropdownMenuLabel>
);

/** Строка действия внутри меню: иконка, заголовок и короткое пояснение. */
export const MenuItem: React.FC<{
  icon: React.ReactNode;
  title: string;
  description?: string;
  /**
   * Короткая метка роли пункта справа (например «этап»): пункт-навигация и
   * пункт-запуск больше не выглядят одинаково.
   */
  badge?: string;
  disabled?: boolean;
  testId?: string;
  onSelect: () => void;
}> = ({ icon, title, description, badge, disabled, testId, onSelect }) => (
  <DropdownMenuItem
    disabled={disabled}
    onSelect={onSelect}
    data-testid={testId}
    className="cursor-pointer items-start gap-3 rounded-xl px-2.5 py-2"
  >
    <span className="mt-0.5 shrink-0 text-muted-foreground">{icon}</span>
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-800 dark:text-zinc-100">
          {title}
        </span>
        {badge ? (
          <span className="shrink-0 rounded-full bg-zinc-100 px-1.5 py-0.5 text-2xs font-semibold text-muted-foreground dark:bg-zinc-800 dark:text-zinc-300">
            {badge}
          </span>
        ) : null}
      </span>
      {description && (
        <span className="text-2xs leading-snug text-muted-foreground">{description}</span>
      )}
    </span>
  </DropdownMenuItem>
);

/** Подменю «…»: иконка + название, раскрывается в отдельную панель. */
export const SubTrigger: React.FC<{ icon: React.ReactNode; label: string }> = ({
  icon,
  label,
}) => (
  <DropdownMenuSubTrigger className="gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-100">
    {icon}
    {label}
  </DropdownMenuSubTrigger>
);
