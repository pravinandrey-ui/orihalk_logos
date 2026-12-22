import React from 'react';
import { cn } from '@/lib/utils';
import { SEGMENT_ACTIVE_CLASS, focusRingClass } from '../ui/selection';
import { useThemeStore, type Theme } from '../../stores/useThemeStore';

/**
 * Быстрый выбор темы в меню профиля — компактная сетка 2×3.
 *
 * Полный выбор с миниатюрами остаётся в «Настройки → Вид и чтение», а это
 * меню даёт переключить тему в один клик, не уходя из книги. Сетка 2×3
 * гарантирует, что все шесть подписей видны целиком.
 */
const THEME_OPTIONS: Array<{ id: Theme; label: string }> = [
  { id: 'light', label: 'Светлая' },
  { id: 'paper', label: 'Бумага' },
  { id: 'contrast', label: 'Контраст' },
  { id: 'dark', label: 'Тёмная' },
  { id: 'slate', label: 'Графит' },
  { id: 'depth', label: 'Глубина' },
];

export const AppearanceMenuSection: React.FC = () => {
  const theme = useThemeStore(state => state.theme);
  const setTheme = useThemeStore(state => state.setTheme);

  return (
    <div className="px-1.5 py-1.5" data-testid="header-appearance">
      <div
        role="group"
        aria-label="Тема оформления"
        data-testid="header-theme-segments"
        className="grid grid-cols-2 gap-1"
      >
        {THEME_OPTIONS.map(option => {
          const active = option.id === theme;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              onClick={() => setTheme(option.id)}
              className={cn(
                'flex h-8 min-w-0 items-center justify-center rounded-lg px-2 text-2xs font-semibold transition-colors',
                focusRingClass,
                active
                  ? SEGMENT_ACTIVE_CLASS
                  : 'text-muted-foreground hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
              )}
            >
              <span className="truncate">{option.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
