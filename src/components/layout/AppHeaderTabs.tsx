import React from 'react';
import { cn } from '@/lib/utils';
import { useErrorLogEntries } from '../../hooks/useErrorLogEntries';
import { visibleTabs, type AppTab, type TabDef } from './appHeaderTabsConstants';

/**
 * Ряд вкладок шапки.
 *
 * Сам реестр разделов (`TABS`, `AppTab`, `TabDef`) живёт в
 * `appHeaderTabsConstants.ts`: компонентный файл экспортирует только компоненты
 * и типы. Тип `AppTab` реэкспортируется здесь — на него завязаны шапка,
 * палитра команд и `Index`.
 */
export type { AppTab } from './appHeaderTabsConstants';

export interface AppHeaderTabsProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  /** Компактный вид — полоса под шапкой на мобиле. */
  compact?: boolean;
  /** Какой ряд показать; по умолчанию — весь реестр (совместимость). */
  tabs?: TabDef[];
  className?: string;
  /**
   * Идентификатор полосы. Ряд вкладок рендерится дважды (десктоп + мобильная
   * полоса), поэтому общий `data-testid` вкладки нашёлся бы дважды: тесты
   * должны сначала выбрать полосу.
   */
  navTestId?: string;
}

/**
 * Ряд вкладок шапки.
 *
 * Точка на «Настройках» — дешёвая замена индикатору, который раньше висел в
 * «Проектах»: если в журнале ошибок есть записи за сессию, на вкладке горит
 * предупреждение. Данные — из того же источника, что и панель в Настройках.
 */
export const AppHeaderTabs: React.FC<AppHeaderTabsProps> = ({
  activeTab,
  onTabChange,
  compact = false,
  tabs,
  className,
  navTestId,
}) => {
  const errorCount = useErrorLogEntries().length;
  const items = tabs ?? visibleTabs();

  return (
    <nav
      data-testid={navTestId}
      className={cn('flex items-center gap-0.5 overflow-x-auto scrollbar-soft', className)}
    >
      {items.map(tab => {
        const isActive = activeTab === tab.id;
        const Icon = tab.icon;
        return (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            aria-current={isActive ? 'page' : undefined}
            data-testid={`app-tab-${tab.id}`}
            className={cn(
              'relative flex items-center gap-2 whitespace-nowrap transition-colors',
              compact ? 'h-10 px-3 text-xs' : 'h-12 px-3.5 text-sm',
              isActive
                ? 'text-foreground font-semibold'
                : 'text-muted-foreground hover:text-foreground font-medium'
            )}
          >
            {/* Активная вкладка — насыщенный текст и акцентная подчёркивающая
                линия ниже. Иконка не красится `primary`: этот цвет принадлежит
                действию и статусу этапа, а не навигации (DESIGN_SYSTEM §4). */}
            <Icon className={cn('h-4 w-4', isActive ? 'opacity-100' : 'opacity-80')} />
            <span>{tab.label}</span>
            {tab.id === 'settings' && errorCount > 0 && (
              <span
                // Точка — индикатор, а не часть имени вкладки: `aria-label`
                // внутри кнопки менял доступное имя «Настройки» на «Настройки в
                // журнале ошибок 1» и ломал точные локаторы/скринридер.
                aria-hidden="true"
                title={`В журнале ошибок ${errorCount} записей за сессию`}
                data-testid="settings-tab-error-dot"
                className="absolute right-1 top-1.5 h-1.5 w-1.5 rounded-full bg-warning"
              />
            )}
            <span
              className={cn(
                'absolute inset-x-2.5 bottom-0 h-[2px] rounded-full bg-primary dark:bg-primary/10 transition-opacity',
                isActive ? 'opacity-100' : 'opacity-0'
              )}
            />
          </button>
        );
      })}
    </nav>
  );
};
