import React, { useState } from 'react';
import {
  ArrowDownUp,
  BarChart3,
  ChevronRight,
  Feather,
  Globe2,
  KeyRound,
  ListTree,
  MoreHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { MobileSheet } from '../ui/mobile-sheet';
import { navRowClass } from '../ui/selection';
import { visibleTabs, type AppTab } from './appHeaderTabsConstants';
import { WORKSPACE_TOP_ROW } from '../workspace/workspaceChrome';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';

interface MobileTabBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  /** Лист «Структура книги»: на телефоне это единственный вход в главы. */
  onOpenChapters: () => void;
  /** Явный раздел «Мир»: план/контекст главы в листе, а не последний выбор. */
  onOpenWorld: () => void;
  /** Открыт ли лист с контекстом — вкладка «Мир» подсвечена. */
  contextOpen: boolean;
  onOpenTransfer: () => void;
  onOpenApiSettings: () => void;
  onOpenApiStats?: () => void;
}

interface TabButton {
  id: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  testId: string;
  onClick: () => void;
}

/**
 * Нижние вкладки телефона: «Главы», «Текст», «Мир», «Ещё».
 *
 * Заменяют вторую строку шапки (шесть разделов) и плавающую кнопку контекста.
 * В шапке остаётся одна строка 48px, а действия, которые раньше жили только в
 * hover-меню дерева глав или в FAB, становятся достижимы большим пальцем.
 *
 * Подпись видна только у активной вкладки — тот же приём, что у компактного
 * ряда вкладок в шапке: экономим ширину, а доступное имя остаётся у всех
 * (`sr-only`), поэтому e2e и скринридеры видят «Главы», «Текст» и т. д.
 *
 * «Мир» — явный раздел плана/контекста, а не «что открывали последним». «Ещё»
 * открывает лист разделов, но когда активен один из них (не рабочая зона),
 * подпись вкладки показывает его название: иначе активная вкладка говорила
 * «Ещё» и не отвечала на вопрос «где я?».
 */
export const MobileTabBar: React.FC<MobileTabBarProps> = ({
  activeTab,
  onSelectTab,
  onOpenChapters,
  onOpenWorld,
  contextOpen,
  onOpenTransfer,
  onOpenApiSettings,
  onOpenApiStats,
}) => {
  const [moreOpen, setMoreOpen] = useState(false);
  const { allowAiConfig, showAi, showExpert } = useInterfaceMode();
  const tabOptions = { showExpert };

  const isWorkspace = activeTab === 'workspace';
  // Активная вкладка «Ещё» говорит названием раздела, в котором мы находимся:
  // реестр шапки — единственный источник подписей, как и в листе «Ещё».
  const activeTabLabel = visibleTabs(tabOptions).find(tab => tab.id === activeTab)?.label ?? 'Ещё';

  const tabs: TabButton[] = [
    {
      id: 'chapters',
      label: 'Главы',
      icon: ListTree,
      active: false,
      testId: 'mobile-tab-chapters',
      onClick: onOpenChapters,
    },
    {
      id: 'text',
      label: 'Текст',
      icon: Feather,
      active: isWorkspace,
      testId: 'mobile-tab-workspace',
      onClick: () => onSelectTab('workspace'),
    },
    {
      id: 'world',
      label: 'Мир',
      icon: Globe2,
      active: isWorkspace && contextOpen,
      testId: 'mobile-tab-world',
      onClick: onOpenWorld,
    },
    {
      id: 'more',
      label: isWorkspace ? 'Ещё' : activeTabLabel,
      icon: MoreHorizontal,
      active: !isWorkspace,
      testId: 'mobile-tab-more',
      onClick: () => setMoreOpen(true),
    },
  ];

  /** Сервисные входы листа «Ещё»: те же диалоги, что и в меню профиля. */
  const actions: Array<{ id: string; label: string; icon: LucideIcon; onClick: () => void }> = [
    ...(allowAiConfig
      ? [{ id: 'api', label: 'Ключи и модели API', icon: KeyRound, onClick: onOpenApiSettings }]
      : []),
    // Статистика токенов — только когда ИИ действительно подключён.
    ...(onOpenApiStats && showAi
      ? [{ id: 'stats', label: 'Расход ИИ', icon: BarChart3, onClick: onOpenApiStats }]
      : []),
    { id: 'transfer', label: 'Файлы', icon: ArrowDownUp, onClick: onOpenTransfer },
  ];

  return (
    <>
      <div className="shrink-0" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <nav
          data-testid="mobile-tab-bar"
          aria-label="Разделы и панели"
          // Высота ровно как у верхней строки рабочей зоны (`WORKSPACE_TOP_ROW`):
          // панель вкладок — такая же служебная строка. Safe-area снизу — внешний
          // отступ обёртки, поэтому на iPhone строка остаётся 48px, а панель
          // растёт вниз под полосу жестов.
          className={cn(
            'flex items-stretch border-t border-zinc-200/80 bg-white/95 backdrop-blur dark:border-zinc-800/80 dark:bg-zinc-950/95',
            WORKSPACE_TOP_ROW
          )}
        >
        {tabs.map(tab => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={tab.onClick}
              aria-current={tab.active ? 'page' : undefined}
              data-testid={tab.testId}
              className={cn(
                'flex h-full flex-1 items-center justify-center gap-1 px-1 text-2xs transition-colors',
                tab.active
                  ? 'font-semibold text-primary'
                  : 'font-medium text-muted-foreground dark:text-muted-foreground'
              )}
            >
              <Icon className={cn('h-4 w-4', tab.active ? 'text-primary' : 'text-muted-foreground dark:text-muted-foreground')} />
              <span className={tab.active ? 'min-w-0 truncate' : 'sr-only'}>{tab.label}</span>
            </button>
          );
        })}
        </nav>
      </div>

      <MobileSheet
        open={moreOpen}
        onOpenChange={setMoreOpen}
        testId="mobile-more-sheet"
        title="Ещё"
        description="Разделы приложения и сервисные входы"
      >
        <div className="space-y-1">
          {visibleTabs(tabOptions)
            .filter(tab => tab.id !== 'workspace')
            .map(tab => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`mobile-more-section-${tab.id}`}
                  aria-current={activeTab === tab.id ? 'page' : undefined}
                  onClick={() => {
                    setMoreOpen(false);
                    onSelectTab(tab.id);
                  }}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium',
                    // Тот же язык выбора, что в списках: нейтральная поверхность
                    // плюс акцентная полоса слева, а не фиолетовая заливка.
                    navRowClass(activeTab === tab.id)
                  )}
                >
                  <Icon className="h-4 w-4 text-muted-foreground dark:text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{tab.label}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
              );
            })}
        </div>

        <div className="my-2 h-px bg-zinc-200/80 dark:bg-zinc-800/80" />

        <div className="space-y-1">
          {actions.map(action => {
            const Icon = action.icon;
            return (
              <button
                key={action.id}
                type="button"
                data-testid={`mobile-more-action-${action.id}`}
                onClick={() => {
                  setMoreOpen(false);
                  action.onClick();
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:text-zinc-200 dark:hover:bg-zinc-900"
              >
                <Icon className="h-4 w-4 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{action.label}</span>
              </button>
            );
          })}
        </div>
      </MobileSheet>
    </>
  );
};
